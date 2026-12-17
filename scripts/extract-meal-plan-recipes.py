#!/usr/bin/env python3
"""Extract and deduplicate the supplied recipe PDFs. Requires PyMuPDF.

Usage: python3 scripts/extract-meal-plan-recipes.py [all five PDF paths]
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

from recipe_pdf_import import COOKBOOKS, REVIEWED_DUPLICATES, extract_cookbook, verify_reviewed_duplicate

ROOT = Path(__file__).resolve().parents[1]


def normalize(text):
    text = unicodedata.normalize("NFD", text).lower()
    return "".join(c for c in text if not unicodedata.combining(c))


def clean(text):
    return re.sub(r"\s+", " ", text).strip()


def write_json(path, value):
    text = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text() == text:
        return
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(text)
    temporary.replace(path)


def ingredient_keys(text, vocabulary):
    """Most specific pattern wins; seasoning lines retain every ingredient."""
    normalized = normalize(text)
    normalized = normalized.replace("fara sare adaugata", " " * len("fara sare adaugata"))
    normalized = re.sub(r"\bfara (?:adaos de )?(?:ulei|seminte)\b", lambda match: " " * len(match[0]), normalized)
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
    keys = list(dict.fromkeys(key for _, _, key in sorted(accepted)))
    if "eggs" in keys and "separat" in normalized:
        keys = [key for key in keys if key not in ("egg-whites", "egg-yolks")]
    if "turkey" in keys and "(sunca slaba)" in normalized:
        keys = [key for key in keys if key != "ham"]
    return keys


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
                ("edamame-pasta", "soy-pasta"),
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
    source_order = ["237_retete_rezistenta_la_insulina.pdf", "Plan_alimentar_pe_30_de_zile_237_retete.pdf", *COOKBOOKS]
    if len({path.name for path in pdf_paths}) != len(pdf_paths):
        raise ValueError("Pass each source PDF only once")
    pdf_paths = sorted(pdf_paths, key=lambda path: source_order.index(path.name) if path.name in source_order else len(source_order))
    vocabulary = json.loads((ROOT / "data/nutrition/recipe-ingredients.json").read_text())
    recipes_by_number = {}
    sources = []
    conflicts = []
    raw_count = 0
    imported_counts = {}
    temporary_images = tempfile.TemporaryDirectory(prefix="forkworkout-recipe-images-")
    image_dir = Path(temporary_images.name)
    for pdf_path in pdf_paths:
        is_plan = "Plan_alimentar" in pdf_path.name
        cookbook = COOKBOOKS.get(pdf_path.name)
        if not cookbook and pdf_path.name not in ("237_retete_rezistenta_la_insulina.pdf", "Plan_alimentar_pe_30_de_zile_237_retete.pdf"):
            raise ValueError(f"Unsupported recipe PDF: {pdf_path.name}")
        source = {"id": cookbook["id"] if cookbook else "meal-plan" if is_plan else "recipe-book",
                  "title": cookbook["title"] if cookbook else "Plan alimentar pe 30 de zile" if is_plan else "237 de rețete pentru rezistența la insulină",
                  "author": "Bogdan Tîrziu", "filename": pdf_path.name,
                  "sha256": hashlib.sha256(pdf_path.read_bytes()).hexdigest()}
        sources.append(source)
        extracted = (extract_cookbook(pdf_path, vocabulary, source, image_dir, (pymupdf, clean, normalize, ingredient_keys))
                     if cookbook else extract_document(pdf_path, vocabulary, source, image_dir))
        imported_counts[source["id"]] = len(extracted)
        raw_count += len(extracted)
        for recipe in extracted:
            number = recipe["sourceRecipeNumber"]
            if recipe["id"] == "meal-plan-12":
                recipe["variantLabel"] = "Cu lapte de migdale și zer"
            # Recipe numbers belong to a book; the newer books start again at 1.
            key = recipe["id"]
            reviewed_target = REVIEWED_DUPLICATES.get((source["id"], recipe["sourcePages"][0]))
            if reviewed_target:
                previous = next((entry for entry in recipes_by_number.values() if any(
                    reference["sourceId"] == reviewed_target[0] and reference["pages"] == [reviewed_target[1]]
                    for reference in entry["sourceReferences"])), None)
                if previous:
                    verify_reviewed_duplicate(previous, recipe, normalize)
                    key = previous["id"]
            previous = recipes_by_number.get(key)
            if previous:
                assert normalize(previous["title"]) == normalize(recipe["title"]), f"Different recipes share number {number}"
                fields = ["servings", "nutrientsPerServing", "instructions", "ingredients", "activeMinutes", "totalMinutes", "description", "tip"]
                differences = [field for field in fields if previous[field] != recipe[field]]
                if differences:
                    conflicts.append({"recipeId": key, "fields": differences,
                                      "sourceReferences": previous["sourceReferences"] + recipe["sourceReferences"],
                                      "sourceValues": {field: [{"sourceId": previous["sourceReferences"][-1]["sourceId"], "value": previous[field]},
                                                               {"sourceId": source["id"], "value": recipe[field]}] for field in differences}})
                recipe["sourceReferences"] = previous["sourceReferences"] + recipe["sourceReferences"]
                if cookbook:
                    # Preserve the canonical ID, but use the traditional book's
                    # more explicit quantities for the reviewed duplicates.
                    recipe["id"] = key
                    recipe["image"] = previous["image"]
            recipes_by_number[key] = recipe
    recipes = list(recipes_by_number.values())
    recipes.sort(key=lambda recipe: (0 if recipe["id"].startswith("meal-plan-") else 1,
                                    recipe["sourceRecipeNumber"] if recipe["id"].startswith("meal-plan-") else recipe["id"]))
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
    # Discard only temporary duplicate photographs; user files are untouched.
    photo_ids = {Path(recipe["image"]).stem for recipe in recipes}
    for path in image_dir.iterdir():
        if path.stem not in photo_ids:
            path.unlink()
    subprocess.run(["node", str(ROOT / "scripts/optimize-recipe-images.mjs"), str(image_dir)], check=True, cwd=ROOT)
    temporary_images.cleanup()
    write_json(output, catalog)
    title_groups = {}
    for recipe in recipes:
        title_groups.setdefault(re.sub(r"[^a-z0-9]", "", normalize(recipe["title"])), []).append(recipe)
    report = {"sourceRecipeCounts": imported_counts, "sourceRecordCount": raw_count, "uniqueRecipeCount": len(recipes),
              "mergedDuplicateCount": catalog["duplicateCount"],
              "mergedRecipes": [{"id": recipe["id"], "title": recipe["title"], "sourceReferences": recipe["sourceReferences"]}
                                for recipe in recipes if len(recipe["sourceReferences"]) > 1],
              "retainedSameTitleVariants": [[{"id": recipe["id"], "title": recipe["title"], "variantLabel": recipe.get("variantLabel"),
                                              "sourceReferences": recipe["sourceReferences"]} for recipe in group]
                                            for group in title_groups.values() if len(group) > 1],
              "sourceNotes": [{"id": recipe["id"], "sourceReferences": recipe["sourceReferences"], "notes": recipe["sourceNotes"]}
                              for recipe in recipes if recipe.get("sourceNotes")]}
    write_json(ROOT / "data/nutrition/recipe-import-report.json", report)
    print(f"Extracted {len(recipes)} recipes and photos to {output.relative_to(ROOT)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, nargs="*", help="Defaults to all five supplied books in canonical order.")
    extract(parser.parse_args().pdf or [ROOT / name for name in (
        "237_retete_rezistenta_la_insulina.pdf", "Plan_alimentar_pe_30_de_zile_237_retete.pdf", *COOKBOOKS)])
