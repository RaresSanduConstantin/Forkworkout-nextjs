#!/usr/bin/env python3
"""Extract and deduplicate the supplied recipe PDFs. Requires PyMuPDF.

Usage: python3 scripts/extract-meal-plan-recipes.py /path/to/book.pdf /path/to/plan.pdf
The ingredient vocabulary is reviewed in data/nutrition/recipe-ingredients.json.
"""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import unicodedata
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]


def normalize(text):
    text = unicodedata.normalize("NFD", text).lower()
    return "".join(c for c in text if not unicodedata.combining(c))


def clean(text):
    return re.sub(r"\s+", " ", text).strip()


def ingredient_keys(text, vocabulary):
    """Most specific pattern wins; seasoning lines retain every ingredient."""
    normalized = normalize(text)
    normalized = normalized.replace("fara sare adaugata", " " * len("fara sare adaugata"))
    normalized = normalized.replace("verzi sau rosii", "verzi sau      ")
    candidates = []
    for ingredient in vocabulary:
        for pattern in ingredient["patterns"]:
            for match in re.finditer(pattern, normalized):
                candidates.append((match.start(), match.end(), ingredient["id"]))
    candidates.sort(key=lambda item: -(item[1] - item[0]))
    accepted = []
    for start, end, key in candidates:
        if not any(start < other_end and end > other_start for other_start, other_end, _ in accepted):
            accepted.append((start, end, key))
    return list(dict.fromkeys(key for _, _, key in sorted(accepted)))


def extract_instructions(page):
    lines = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            lines.append((line["bbox"], clean("".join(s["text"] for s in line["spans"]))))
    end = min(bbox[1] for bbox, text in lines if text == "SFATUL MEU")
    markers = sorted(
        [(int(text), bbox[1] - 6) for bbox, text in lines
         if bbox[0] < 50 and text.isdigit() and 65 < bbox[1] < end],
        key=lambda item: item[0],
    )
    assert [n for n, _ in markers] == list(range(1, len(markers) + 1))
    steps = []
    for index, (_, start) in enumerate(markers):
        stop = markers[index + 1][1] if index + 1 < len(markers) else end
        content = sorted(
            [(bbox[1], text) for bbox, text in lines if bbox[0] > 55 and start <= bbox[1] < stop],
            key=lambda item: item[0],
        )
        steps.append(clean(" ".join(text for _, text in content)))
    return steps


def extract_document(pdf_path, vocabulary, source, image_dir):
    document = pymupdf.open(pdf_path)
    recipes = []
    for page_index, page in enumerate(document):
        raw = page.get_text()
        header = re.search(r"REȚETA\s+([\d ]+?)\s*·\s*([^\n]+)", raw)
        if not header:
            continue
        number = int(header[1].replace(" ", ""))
        blocks = page.get_text("blocks")
        ingredient_header = next(b for b in blocks if b[4].strip() == "Ingrediente")
        metadata = next(b for b in blocks if "⏱" in b[4])
        title = clean(raw.split("⏱")[0])
        timing = re.search(r"⏱ (\d+) min(?: lucru · (\d+) min în total)?", raw)
        servings = int(re.search(r"(\d+) porți", raw)[1])
        description = next(b for b in blocks if b[1] > metadata[3] and b[3] < ingredient_header[1]
                           and not re.fullmatch(r"[\d,]+ g carbohidrați", clean(b[4])))
        ingredients = []
        for block in sorted(blocks, key=lambda b: (b[1], b[0])):
            if not (ingredient_header[3] < block[1] < 625):
                continue
            text = clean(block[4])
            # The book's separate sweetener guide isn't part of the recipe browser.
            text = text.replace(", vezi ghidul îndulcitorilor", "")
            keys = ingredient_keys(text, vocabulary)
            if not keys:
                if text == "spiralat" and ingredients:
                    ingredients[-1]["text"] += " " + text
                    continue
                raise ValueError(f"Unmapped ingredient in recipe {number}: {text}")
            if "protein-powder" in keys and "vanilla" in keys:
                keys.remove("vanilla")  # The flavour of the powder, not another ingredient.
            if "portocală (opțional)" in text and "orange" in keys:
                keys.remove("orange")
            alternatives = [keys]
            # These are genuine substitutions in the original ingredient list.
            substitutions = {
                ("quark", "cottage-cheese"),
                ("tahini", "peanut-butter"),
                ("edamame", "peas"),
                ("sea-bream", "sea-bass"),
                ("portobello", "mushrooms"),
                ("lime", "lemon"),
                ("vegetable-stock", "water"),
                ("vegetable-stock", "chicken-stock"),
                ("vegetable-stock", "beef-stock"),
                ("mint", "dill"),
                ("dill", "parsley"),
                ("coriander", "parsley"),
                ("coriander", "mint"),
                ("sumac", "paprika"),
                ("sumac", "lemon"),
                ("halloumi", "telemea"),
                ("ghee", "olive-oil"),
            }
            for first, second in sorted(substitutions):
                if first in keys and second in keys and "sau" in text:
                    alternatives = [
                        [key for key in option if key != removed]
                        for option in alternatives for removed in (first, second)
                    ]
            ingredients.append({"text": text, "alternatives": alternatives,
                                **({"optional": True} if "opțional" in text and len(keys) == 1 else {})})
        next_page = document[page_index + 1]
        steps = extract_instructions(next_page)
        nutrient_text = next_page.get_text().split("VALORI PE PORȚIE\n", 1)[1]
        nutrients = {}
        for label, key in [("kcal", "caloriesKcal"), ("proteine", "proteinG"),
                           ("carbohidrați", "carbsG"), ("grăsimi", "fatG"), ("fibre", "fibreG")]:
            value = re.search(r"([\d,]+)(?: g)?\s+" + label, nutrient_text)
            nutrients[key] = float(value[1].replace(",", "."))
        tip_blocks = next_page.get_text("blocks")
        tip_start = next(b for b in tip_blocks if b[4].startswith("SFATUL MEU"))
        tip = clean(tip_start[4].removeprefix("SFATUL MEU"))
        if not tip:
            tip = clean(next(b[4] for b in tip_blocks if b[1] > tip_start[3]))
        if source["id"] == "meal-plan":
            meal = ["breakfast", "lunch", "dinner", "snacks", "dessert"][len(recipes) // 7]
        elif header[2] == "MIC DEJUN" or 191 <= number <= 195:
            meal = "breakfast"
        elif header[2] == "GUSTĂRI" or 228 <= number <= 230:
            meal = "snacks"
        elif header[2] == "DESERTURI" or number >= 231:
            meal = "dessert"
        else:
            meal = "lunch"
        active_minutes = int(timing[1])
        # Waiting/chilling time doesn't make a recipe harder to prepare.
        difficulty = "easy" if active_minutes <= 20 and len(steps) <= 5 else "medium"
        if number in (153, 180, 232) or (meal == "dessert" and active_minutes >= 25 and len(steps) >= 7):
            difficulty = "hard"
        image = max(page.get_images(), key=lambda entry: entry[2] * entry[3])
        image_data = document.extract_image(image[0])
        image_path = image_dir / f"meal-plan-{number}.{image_data['ext']}"
        image_path.write_bytes(image_data["image"])
        recipes.append({
            "id": f"meal-plan-{number}", "sourceRecipeNumber": number,
            "sourcePages": [page_index + 1, page_index + 2],
            "sourceReferences": [{"sourceId": source["id"], "title": source["title"], "pages": [page_index + 1, page_index + 2]}],
            "title": title, "description": clean(description[4]), "meal": meal,
            "mealOptions": ["lunch", "dinner"] if meal in ("lunch", "dinner") else [meal],
            "category": header[2],
            "activeMinutes": active_minutes, "totalMinutes": int(timing[2] or timing[1]),
            "servings": servings, "difficulty": difficulty,
            "image": f"/images/recipes/meal-plan-{number}.webp",
            "ingredients": ingredients, "instructions": steps, "tip": tip,
            "nutrientsPerServing": nutrients,
        })
    expected = 35 if source["id"] == "meal-plan" else 237
    assert len(recipes) == expected, f"Expected {expected} recipes in {pdf_path.name}, found {len(recipes)}"
    assert all(r["instructions"] and all(r["instructions"]) and r["ingredients"] for r in recipes)
    return recipes


def extract(pdf_paths):
    vocabulary = json.loads((ROOT / "data/nutrition/recipe-ingredients.json").read_text())
    recipes_by_number = {}
    sources = []
    conflicts = []
    temporary_images = tempfile.TemporaryDirectory(prefix="forkworkout-recipe-images-")
    image_dir = Path(temporary_images.name)
    for pdf_path in pdf_paths:
        is_plan = "Plan_alimentar" in pdf_path.name
        source = {"id": "meal-plan" if is_plan else "recipe-book",
                  "title": "Plan alimentar pe 30 de zile" if is_plan else "237 de rețete pentru rezistența la insulină",
                  "author": "Bogdan Tîrziu", "filename": pdf_path.name,
                  "sha256": hashlib.sha256(pdf_path.read_bytes()).hexdigest()}
        sources.append(source)
        for recipe in extract_document(pdf_path, vocabulary, source, image_dir):
            number = recipe["sourceRecipeNumber"]
            previous = recipes_by_number.get(number)
            if previous:
                assert normalize(previous["title"]) == normalize(recipe["title"]), f"Different recipes share number {number}"
                fields = ["servings", "nutrientsPerServing", "instructions", "ingredients"]
                differences = [field for field in fields if previous[field] != recipe[field]]
                if differences:
                    conflicts.append({"recipeNumber": number, "fields": differences})
                recipe["sourceReferences"] = previous["sourceReferences"] + recipe["sourceReferences"]
            recipes_by_number[number] = recipe
    recipes = sorted(recipes_by_number.values(), key=lambda recipe: recipe["sourceRecipeNumber"])
    used_ids = {key for recipe in recipes for ingredient in recipe["ingredients"] for option in ingredient["alternatives"] for key in option}
    catalog = {
        "version": 1,
        "source": next((source for source in sources if source["id"] == "recipe-book"), sources[0]),
        "sources": sources,
        "duplicateCount": sum(len(recipe["sourceReferences"]) - 1 for recipe in recipes),
        "sourceDifferences": conflicts,
        "ingredients": [{k: v for k, v in ingredient.items() if k != "patterns"} for ingredient in vocabulary if ingredient["id"] in used_ids],
        "recipes": recipes,
    }
    output = ROOT / "data/nutrition/suggested-recipes.json"
    subprocess.run(["node", str(ROOT / "scripts/optimize-recipe-images.mjs"), str(image_dir)], check=True)
    temporary_images.cleanup()
    output.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")
    print(f"Extracted {len(recipes)} recipes and photos to {output.relative_to(ROOT)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, nargs="+")
    extract(parser.parse_args().pdf)
