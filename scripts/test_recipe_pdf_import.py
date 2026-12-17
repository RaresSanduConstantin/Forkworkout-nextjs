"""Run with: python3 -m unittest discover -s scripts -p 'test_*.py'."""

import copy
import unittest

from recipe_pdf_import import collapse_variant_fillings, ingredient_options, verify_reviewed_duplicate


class RecipeImportTests(unittest.TestCase):
    vocabulary = [{"id": key, "patterns": [key]} for key in ("milk", "yogurt", "salt", "pepper", "flour")]

    def test_substitutions_keep_other_required_ingredients(self):
        self.assertEqual(ingredient_options("milk sau yogurt, salt", ["milk", "yogurt", "salt"], self.vocabulary),
                         [["yogurt", "salt"], ["milk", "salt"]])
        self.assertEqual(ingredient_options("salt, pepper", ["salt", "pepper"], self.vocabulary), [["salt", "pepper"]])

    def test_quantity_slashes_are_not_substitutions(self):
        self.assertEqual(ingredient_options("milk 1/2 flour", ["milk", "flour"], self.vocabulary), [["milk", "flour"]])
        self.assertEqual(ingredient_options("milk/yogurt", ["milk", "yogurt"], self.vocabulary), [["yogurt"], ["milk"]])

    def test_one_whole_filling_is_required(self):
        ingredients = [{"text": "eggs", "alternatives": [["eggs"]]},
                       {"text": "tuna", "group": "VARIANTĂ 1", "alternatives": [["tuna"]]},
                       {"text": "yogurt", "group": "VARIANTĂ 1", "alternatives": [["yogurt"]]},
                       {"text": "chickpeas", "group": "VARIANTĂ 2", "alternatives": [["chickpeas"]]},
                       {"text": "salt", "group": "VARIANTĂ 2", "alternatives": [["salt"]]}]
        result = collapse_variant_fillings(ingredients)
        self.assertEqual(result[0], ingredients[0])
        self.assertEqual(result[1]["alternatives"], [["tuna", "yogurt"], ["chickpeas", "salt"]])

    def test_same_title_does_not_authorize_merging_changed_food_or_quantities(self):
        original = {"id": "one", "title": "Recipe", "servings": 2, "nutrientsPerServing": {"proteinG": 20},
                    "instructions": ["Mix and bake."], "ingredients": [{"text": "2 eggs", "alternatives": [["eggs"]]}]}
        incoming = copy.deepcopy(original)
        incoming["id"] = "two"
        verify_reviewed_duplicate(original, incoming, str.lower)
        for field, value in [("servings", 4), ("nutrientsPerServing", {"proteinG": 10}),
                             ("ingredients", [{"text": "2 tofu", "alternatives": [["tofu"]]}]),
                             ("ingredients", [{"text": "4 eggs", "alternatives": [["eggs"]]}]), ("instructions", ["Chill overnight."])]:
            changed = {**incoming, field: value}
            with self.assertRaises(ValueError):
                verify_reviewed_duplicate(original, changed, str.lower)


if __name__ == "__main__":
    unittest.main()
