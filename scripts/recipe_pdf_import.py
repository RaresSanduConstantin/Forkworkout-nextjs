"""Position-aware extraction and conservative duplicate review for the newer books."""

import itertools
import re


COOKBOOKS = {
    "RETETE-DE-POSTv2.pdf": {
        "id": "fasting", "title": "142 de rețete de post", "count": 142,
        "chapters": [(85, "Mic dejun", "breakfast"), (91, "Aperitive și gustări fresh", "snacks"),
                     (108, "Tartinabile și pateuri vegetale", "snacks"), (119, "Salate consistente și boluri", "lunch"),
                     (133, "Supe și ciorbe", "lunch"), (147, "Feluri principale reinterpretate", "lunch"),
                     (166, "Garnituri și legume la cuptor", "lunch"), (177, "Pâine și patiserie de post", "snacks"),
                     (188, "Sosuri și dressinguri", "snacks"), (199, "Băuturi și smoothie-uri", "snacks"),
                     (215, "Deserturi fără regrete", "dessert")],
    },
    "RETETE-INTERNATIONALEv2.pdf": {
        "id": "international", "title": "120 de rețete internaționale", "count": 120,
        "chapters": [(51, "Aperitive și gustări fresh", "snacks"), (61, "Aperitive și gustări fresh", "lunch"),
                     (76, "Feluri principale reinterpretate", "lunch"), (111, "Pâine și preparate de tip brunch", "breakfast"),
                     (124, "Deserturi fără regrete", "dessert")],
    },
    "RETETE-TRADITIONALEv3.pdf": {
        "id": "traditional", "title": "100 de rețete tradiționale", "count": 100,
        "chapters": [(155, "Mic dejun și gustări", "breakfast"), (163, "Supe și ciorbe", "lunch"),
                     (177, "Feluri principale clasice, mai ușoare", "lunch"), (199, "Pește — Dunăre și Marea Neagră", "lunch"),
                     (208, "Garnituri inteligente", "lunch"), (221, "Pâine și aluaturi românești", "snacks"),
                     (233, "Deserturi cu mai puțin zahăr", "dessert"), (250, "Sărbători ușoare", "lunch")],
    },
}

# Reviewed against the source pages. Drob differs only in metric annotations and
# list layout; the traditional text is more detailed. Never merge by title alone.
REVIEWED_DUPLICATES = {("traditional", 213): ("international", 84),
                       ("traditional", 251): ("international", 79)}
VARIANT_LABELS = {
    ("fasting", 120): "Cu avocado", ("traditional", 161): "Cu oregano",
    ("international", 53): "Cu iaurt", ("traditional", 214): "Fără iaurt",
    ("international", 159): "Cu iaurt, fără zer",
}
SOURCE_NOTES = {
    ("international", 58): ["Instrucțiunile folosesc ouă, dar lista din PDF nu precizează numărul de ouă."],
    ("fasting", 150): ["Instrucțiunile menționează morcovi, dar lista din PDF conține vinete și dovlecel, fără morcovi."],
    ("traditional", 190): ["Instrucțiunile menționează legume care nu apar în lista de ingrediente din PDF."],
}


def joined(lines, clean):
    # Undo a word broken at a line end, retaining compound words such as
    # floarea-soarelui. Most wraps need only a space.
    return clean(" ".join(lines)).replace("floarea- soarelui", "floarea-soarelui").replace("plant- based", "plant-based")


def extract_cookbook(pdf_path, vocabulary, source, image_dir, helpers):
    pymupdf, clean, normalize, ingredient_keys = helpers
    settings = COOKBOOKS[pdf_path.name]
    recipes = []
    with pymupdf.open(pdf_path) as document:
        for page_index, page in enumerate(document):
            raw = page.get_text()
            if "INSTRUCȚIUNI" not in raw:
                continue
            page_number = page_index + 1
            context = f"{pdf_path.name}, page {page_number}"
            lines = []
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    lines.append({"box": line["bbox"], "text": clean("".join(span["text"] for span in line["spans"])),
                                  "size": max(span["size"] for span in line["spans"]),
                                  "bold": all("Bold" in span["font"] for span in line["spans"])})

            def heading(text):
                return next(line for line in lines if line["text"] == text)

            ingredients_header, instructions_header, macro_header, tips_header = [
                heading(text) for text in ("INGREDIENTE", "INSTRUCȚIUNI", "MACRO/PORȚIE", "SFATURI PRACTICE")]
            title = joined([line["text"] for line in lines if line["size"] > 8
                            and 215 < line["box"][1] < min(ingredients_header["box"][1], instructions_header["box"][1])], clean)
            # Bullets are vector circles, not PDF text. They identify the start
            # of each ingredient even when its amount wraps onto another line.
            dots = [drawing["rect"] for drawing in page.get_drawings() if drawing["type"] == "f"
                    and 1 < drawing["rect"].width < 4 and 1 < drawing["rect"].height < 4]
            left = sorted([line for line in lines if line["box"][0] < 150 and line["size"] < 9
                           and ingredients_header["box"][1] + 12 < line["box"][1]
                           and (macro_header["box"][0] >= 150 or line["box"][1] < macro_header["box"][1])],
                          key=lambda line: (line["box"][1], line["box"][0]))
            ingredient_groups = []
            group, buffer, heading_open = "", [], False

            def flush_ingredient():
                if buffer:
                    ingredient_groups.append({"text": joined(buffer, clean), **({"group": group} if group else {})})
                    buffer.clear()

            for line in left:
                text, box = line["text"], line["box"]
                bullet = any(rect.x1 < box[0] and box[0] - rect.x1 < 15 and box[1] < rect.y0 < box[3] for rect in dots)
                if (line["bold"] and not bullet) or (text.endswith(":") and not re.search(r"\d", text)):
                    flush_ingredient()
                    # A section heading can itself wrap.
                    group = joined([group, text], clean) if heading_open else text
                    heading_open = True
                elif text.lower() == "sau":
                    flush_ingredient()
                    buffer.append(text)
                elif bullet:
                    if buffer == ["sau"] and ingredient_groups:
                        buffer[:] = [ingredient_groups.pop()["text"], "sau", text]
                    else:
                        flush_ingredient()
                        buffer.append(text)
                    heading_open = False
                else:
                    buffer.append(text)
            flush_ingredient()
            ingredients = []
            for item in ingredient_groups:
                text = item["text"]
                matching_text = normalize(text)
                # Expand these source shorthands for matching, preserving the
                # verbatim quantities and wording in the displayed text.
                if "lapte de ovaz (sau migdale)" in matching_text:
                    matching_text = matching_text.replace("(sau migdale)", "(sau lapte de migdale)")
                matching_text = matching_text.replace("(1.5% sau vegetal)", "(1.5% sau lapte vegetal)")
                matching_text = matching_text.replace("mix de seminte: in, floarea-soarelui, dovleac, susan",
                                                     "seminte de in, seminte de floarea-soarelui, seminte de dovleac, seminte de susan")
                keys = ingredient_keys(matching_text, vocabulary)
                if "mixed-herbs" in keys and any(key in keys for key in ("paprika", "salt", "pepper", "garlic-powder", "oregano")):
                    keys.remove("mixed-herbs")
                if not keys:
                    raise ValueError(f"Unmapped ingredient in {context}: {text}")
                alternatives = ingredient_options(matching_text, keys, vocabulary)
                ingredients.append({**item, "alternatives": alternatives,
                                    **({"optional": True} if (len(keys) == 1 or matching_text.startswith(("optional", "[optional]")))
                                       and "optional" in matching_text else {})})
            ingredients = collapse_variant_fillings(ingredients)

            right = sorted([line for line in lines if line["box"][0] >= 150
                            and instructions_header["box"][3] - 1 < line["box"][1] < tips_header["box"][1]],
                           key=lambda line: (line["box"][1], line["box"][0]))
            first_step = next(index for index, line in enumerate(right) if re.match(r"^1\s*\.", line["text"]))
            description = joined([line["text"] for line in right[:first_step] if not line["bold"]], clean)
            initial_section = joined([line["text"] for line in right[:first_step] if line["bold"]], clean)
            steps, buffer, section = [], [], initial_section + ": " if initial_section else ""
            for line in right[first_step:]:
                text = line["text"]
                marker = re.match(r"^(\d+)\s*\.\s*(.*)", text)
                if marker or line["bold"]:
                    if buffer:
                        steps.append(joined(buffer, clean))
                        buffer = []
                    if line["bold"]:
                        section = (marker[2] if marker else text).rstrip(":") + ": "
                    else:
                        buffer = [section + marker[2]]
                        section = ""
                else:
                    buffer.append(text)
            if buffer:
                steps.append(joined(buffer, clean))

            details = sorted([line for line in lines if line["box"][0] >= tips_header["box"][0] - 4
                              and line["box"][1] > tips_header["box"][3] and line["size"] < 9
                              and (macro_header["box"][0] < 150 or line["box"][1] < macro_header["box"][1])],
                             key=lambda line: (line["box"][1], line["box"][0]))
            details_text = joined([line["text"] for line in details], clean)
            tip = re.split(r"Alergeni\s*:", details_text, maxsplit=1)[0].strip()
            source_dietary_notes = "Alergeni: " + details_text.split("Alergeni:", 1)[1] if "Alergeni:" in details_text else ""
            # Nutrient objects can precede their heading in PDF stream order.
            # Restrict extraction to the left column below the macro heading.
            macro_lines = [line for line in sorted(lines, key=lambda line: line["box"][1])
                           if (line["box"][0] < 150) == (macro_header["box"][0] < 150) and line["box"][1] > macro_header["box"][1] + 14
                           and (tips_header["box"][0] >= 150 or line["box"][1] < tips_header["box"][1])]
            macro_text = joined([line["text"] for line in macro_lines], clean)
            nutrients, nutrient_labels = {}, {}
            for label, key in [("Calorii", "caloriesKcal"), ("Proteine", "proteinG"),
                               ("Carbohidrați", "carbsG"), ("Grăsimi", "fatG"), ("fibre", "fibreG"), ("zaharuri", "sugarG")]:
                match = re.search(label + r"\)?\s*:?\s*([~≈]?\s*(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?\s*(?:kcal|g)?)", macro_text, re.I)
                if not match:
                    if key in ("fibreG", "sugarG"):
                        continue
                    raise ValueError(f"Missing {label} in {context}")
                nutrients[key] = float(match[2].replace(",", "."))
                nutrient_labels[key] = match[1].strip()
            saturated = re.search(r"saturate\)?\s*:?\s*[~≈]?\s*(\d+(?:[.,]\d+)?)", macro_text)
            serving_label = joined([line["text"] for line in macro_lines
                                    if not re.search(r"Calorii|Proteine|Carbohidrați|Grăsimi|fibre|saturate|zaharuri", line["text"], re.I)], clean)
            top_yield = next(line["text"] for line in lines if line["box"][1] < 30 and line["box"][0] < 100)
            batch_label = next((line["text"].strip("() ") for line in lines if 90 < line["box"][0] < 150
                                and abs(line["box"][1] - ingredients_header["box"][1]) < 8 and line["size"] > 9), top_yield)
            # One loaf is not one nutritional serving (the book gives kcal per
            # slice but no slice count). Keep the unknown count explicit.
            batch_match = re.search(r"(\d+)\s+(?:porți|porti|buc|chifl|turt|turte|bato|felii|bilu|mici)", batch_label, re.I)
            servings = int(batch_match[1]) if batch_match else (8 if "1/8" in serving_label else None)
            top_portions = re.search(r"(\d+)\s+porți", top_yield, re.I)
            if top_portions and not re.search(r"porți|porti", batch_label, re.I):
                servings = int(top_portions[1])
            source_notes = list(SOURCE_NOTES.get((settings["id"], page_number), []))
            top_units = re.fullmatch(r"(\d+)\s+(.+)", normalize(top_yield))
            batch_units = re.fullmatch(r"(\d+)\s+(.+)", normalize(batch_label))
            if top_units and batch_units and top_units[2] == batch_units[2] and top_units[1] != batch_units[1]:
                source_notes.append(f"PDF-ul indică «{top_yield}» în antet și «{batch_label}» lângă ingrediente; numărul de porții nu este clar.")
                servings = None
            timing_label = next(line["text"] for line in lines if line["box"][1] < 30 and re.search(r"\d+\s+minute", line["text"]))
            minutes = int(re.search(r"(\d+)\s+minute", timing_label)[1])
            _, category, meal = next(chapter for chapter in reversed(settings["chapters"]) if chapter[0] <= page_number)
            if settings["id"] == "traditional" and page_number in (223, 226, 227, 228, 254, 255, 256, 257, 262):
                meal = "dessert"
            difficulty = "easy" if minutes <= 20 and len(steps) <= 5 else "medium"
            if meal == "dessert" and minutes >= 25 and len(steps) >= 7:
                difficulty = "hard"
            recipe_id = f"{settings['id']}-{len(recipes) + 1}"
            images = [entry for entry in page.get_images() if page.get_image_rects(entry[0])
                      and any(rect.y0 < 100 and rect.y1 > 150 for rect in page.get_image_rects(entry[0]))]
            image = max(images, key=lambda entry: entry[2] * entry[3])
            image_data = document.extract_image(image[0])
            (image_dir / f"{recipe_id}.{image_data['ext']}").write_bytes(image_data["image"])
            recipes.append({
                "id": recipe_id, "sourceRecipeNumber": len(recipes) + 1,
                "sourcePages": [page_number],
                "sourceReferences": [{"sourceId": source["id"], "title": source["title"], "pages": [page_number]}],
                "title": title, "description": description, "category": category, "meal": meal,
                "mealOptions": ["lunch", "dinner"] if meal == "lunch" else [meal],
                "activeMinutes": minutes, "totalMinutes": minutes, "timeBasis": "source-unspecified",
                "servings": servings, "yieldLabel": batch_label,
                "sourceYieldLabels": {"header": top_yield, "ingredients": batch_label}, "difficulty": difficulty,
                "image": f"/images/recipes/{recipe_id}.webp", "ingredients": ingredients,
                "instructions": steps, "tip": tip, "nutrientsPerServing": nutrients, "nutrientLabels": nutrient_labels,
                **({"saturatedFatPerServingG": float(saturated[1].replace(",", "."))} if saturated else {}),
                **({"servingLabel": serving_label} if serving_label else {}),
                **({"sourceDietaryNotes": source_dietary_notes} if source_dietary_notes else {}),
                **({"variantLabel": VARIANT_LABELS[(settings["id"], page_number)]} if (settings["id"], page_number) in VARIANT_LABELS else {}),
                **({"sourceNotes": source_notes} if source_notes else {}),
            })
            if not (title and description and ingredients and steps and all(steps)):
                raise ValueError(f"Incomplete recipe in {context}")
    if len(recipes) != settings["count"]:
        raise ValueError(f"Expected {settings['count']} recipes in {pdf_path.name}, found {len(recipes)}")
    return recipes


def ingredient_options(text, keys, vocabulary):
    """Only explicit source substitutions create OR branches; commas mean AND."""
    spans = []
    for entry in vocabulary:
        if entry["id"] in keys:
            for pattern in entry["patterns"]:
                spans.extend((match.start(), match.end(), entry["id"]) for match in re.finditer(pattern, text))
    spans.sort(key=lambda span: -(span[1] - span[0]))
    accepted = []
    for start, end, key in spans:
        if not any(start < other_end and end > other_start for other_start, other_end, _ in accepted):
            accepted.append((start, end, key))
    accepted.sort()
    options = [keys]
    for separator in re.finditer(r"\bsau\b|/", text):
        before = [span for span in accepted if span[1] <= separator.start()]
        after = [span for span in accepted if span[0] >= separator.end()]
        if not before or not after:
            continue
        first, second = before[-1], after[0]
        if separator[0] == "/" and re.search(r"[\w\d]", text[first[1]:separator.start()] + text[separator.end():second[0]]):
            continue
        # A slash in a quantity/unit is not an ingredient substitution.
        between = text[first[1]:second[0]]
        if first[2] != second[2] and not re.search(r"[,;+]|\bsi\b", between):
            options = [[key for key in option if key != removed] for option in options for removed in (first[2], second[2])]
    return [list(option) for option in dict.fromkeys(tuple(option) for option in options) if option]


def verify_reviewed_duplicate(previous, incoming, normalize):
    """Stop for review if a revised PDF no longer matches an approved pair."""
    def ingredient_ids(recipe):
        return {key for ingredient in recipe["ingredients"] for option in ingredient["alternatives"] for key in option}

    def steps(recipe):
        return [re.sub(r"[^a-z0-9]", "", re.sub(r"\bde\b", "", normalize(step))) for step in recipe["instructions"]]

    def amounts(recipe):
        # Ignore optional metric annotations in parentheses, but retain each
        # listed leading quantity and its mass/volume unit.
        matches = [re.match(r"(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)?\b", normalize(ingredient["text"]))
                   for ingredient in recipe["ingredients"]]
        return sorted((float(match[1].replace(",", ".")), match[2] or "count") for match in matches if match)

    if not (normalize(previous["title"]) == normalize(incoming["title"])
            and previous["servings"] == incoming["servings"]
            and previous["nutrientsPerServing"] == incoming["nutrientsPerServing"]
            and ingredient_ids(previous) == ingredient_ids(incoming)
            and amounts(previous) == amounts(incoming)
            and steps(previous) == steps(incoming)):
        raise ValueError(f"Reviewed duplicate changed; inspect {previous['id']} and {incoming['id']} before merging")


def collapse_variant_fillings(ingredients):
    """Whole alternative fillings require one complete variant, never both."""
    variants = [item for item in ingredients if item.get("group", "").startswith("VARIANTĂ")]
    if not variants:
        return ingredients
    groups = list(dict.fromkeys(item["group"] for item in variants))
    options = []
    labels = []
    for group in groups:
        items = [item for item in variants if item["group"] == group]
        labels.append(group + " " + "; ".join(item["text"] for item in items))
        for combination in itertools.product(*(item["alternatives"] for item in items if not item.get("optional"))):
            options.append(list(dict.fromkeys(itertools.chain.from_iterable(combination))))
    return [item for item in ingredients if item not in variants] + [{"text": " sau ".join(labels), "alternatives": options}]
