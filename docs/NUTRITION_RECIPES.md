# Suggested recipes

Nutrition → Suggested Recipes offers a bundled, offline recipe collection.
It is separate from the user's saved recipes, favourites, and daily food log.
Browsing and kitchen filters do not write to browser storage or call an API.

## Sources

| PDF | Pages | Recipe records |
| --- | ---: | ---: |
| `237_retete_rezistenta_la_insulina.pdf` | 535 | 237 |
| `Plan_alimentar_pe_30_de_zile_237_retete.pdf` | 104 | 35 |
| `RETETE-DE-POSTv2.pdf` | 269 | 142 |
| `RETETE-INTERNATIONALEv2.pdf` | 206 | 120 |
| `RETETE-TRADITIONALEv3.pdf` | 295 | 100 |

The five user-supplied PDFs contain **634 recipe records**, consolidated into
**597 unique recipes with photographs**. The newer books add **360 unique
recipes** after merging two repeats. Recipes retain the original Romanian text.
Only the complete, photographed recipe sections enter the app catalog;
introductory nutrition advice, promotion, and the separate DIY foundation guides
are not presented as additional complete recipe cards.

### Duplicate review

- The original book and bonus meal plan overlap on **35** numbered recipes.
  Numbers identify duplicates only within that original pair of publications;
  titles must agree. Their ingredients, instructions, servings, and nutrients
  match. The plan remains canonical for those records.
- **Tocană de legume cu orez** (international PDF p.84, traditional PDF p.213)
  and **Drob de miel tradițional** (international p.79, traditional p.251) are
  the two reviewed additional repeats. They retain their international IDs and
  photographs, use the traditional book's more explicit text, and reference
  both pages. Differences, including preparation times and metric annotations,
  are preserved with values from each source in `sourceDifferences`.
- Same-title eggplant salads, bean salads, and cocoa/strawberry chia puddings
  use different ingredients or quantities. These remain separate recipes with
  clarifying variant badges. Similar instructions alone do not authorize a
  merge: several smoothie recipes reuse instructions with different foods.
- Import rules verify each reviewed duplicate's title, ingredient identities,
  portions, nutrients, and instructions before merging. Changed PDFs require
  another review. IDs are namespaced by book; every source recipe remains
  traceable through its PDF page reference.
- `data/nutrition/recipe-import-report.json` records per-source counts, all 37
  merged repeats, retained same-title variants, and source inconsistencies.

### Original book and meal plan

- Files supplied by the user: `237_retete_rezistenta_la_insulina.pdf` (535
  pages) and `Plan_alimentar_pe_30_de_zile_237_retete.pdf` (104 pages).
- Titles: **237 de rețete pentru rezistența la insulină** and **Plan alimentar
  pe 30 de zile**, Bogdan Tîrziu.
- The book contains **237 complete recipes**. The bonus plan repeats **35** of
  them, seven each for breakfast, lunch, dinner, snacks, and dessert.
- These two sources contribute 237 unique recipes. All 35 overlapping records have
  identical ingredients, steps, portions, and nutrients; they retain references
  to both sources. Stable original recipe numbers identify duplicates; matching
  titles are required before merging. Conflicting fields are recorded in the
  catalog's `sourceDifferences` rather than silently discarded. Pass the book
  first and the plan second so the plan is canonical for overlapping records.
- Each catalog record retains its original recipe number and one-based PDF page
  references. Recipe numbers 77 and 177 have split digits in PDF text extraction;
  the importer normalizes them. Wrapped ingredient and instruction text is joined.
- Names, descriptions, ingredient amounts, instructions, tips, photos, batch
  serving counts, and per-serving calories/macros/fibre come from those pages.
  Original Romanian text is retained. The separate sweetener-guide reference
  is omitted from ingredients, while the actual sweetener alternative is kept.
- Source filenames and SHA-256 hashes are recorded in the generated JSON.

Author credits, original recipe numbers, and PDF page references are retained
as import metadata and are not displayed in the recipe browser or detail view.

## Files and regeneration

- `data/nutrition/recipe-ingredients.json`: reviewed ingredient vocabulary,
  extraction patterns, English/Romanian search aliases, pantry basics.
- `data/nutrition/suggested-recipes.json`: generated app catalog.
- `public/images/recipes/{meal-plan,fasting,international,traditional}-*.webp`:
  597 extracted photographs, resized to at most 800 pixels and compressed as
  WebP (the 360 new photographs add approximately 12.8 MiB).
- `scripts/extract-meal-plan-recipes.py`: repeatable extraction from the source
  PDFs, using text positions to preserve wrapped ingredients and numbered steps.
- `scripts/recipe_pdf_import.py`: extraction for the three newer layouts,
  matching vector bullets to text lines, preserving ingredient sections and
  alternative fillings, and verifying reviewed duplicate pairs.
- `scripts/optimize-recipe-images.mjs`: photo conversion using Next's existing
  Sharp dependency. JPEG intermediates remain in a temporary directory.
- `lib/nutrition/suggested-recipes.ts`: search, filters, sorting, and matching.
- `components/nutrition/SuggestedRecipes.tsx`: lazily loaded browser and details.

With PyMuPDF installed in a Python environment:

```sh
python3 scripts/extract-meal-plan-recipes.py
python3 -m unittest discover -s scripts -p 'test_*.py'
```

The default imports all five PDFs from the repository root in canonical order.
When using files elsewhere, pass all five paths explicitly. Input order is
normalized so overlapping records regenerate consistently. Unsupported filenames
and repeated input files fail before catalog output is replaced.

PyMuPDF is a development extraction tool, not a JavaScript/runtime dependency.
The source PDFs stay outside `public/`; the app only ships extracted records
and photographs. Regeneration is deterministic for the same PDF and vocabulary.
After regeneration, run the recipe tests, lint, and production build. Check the
service-worker manifest includes every recipe photograph and the recipe JS chunk.
Images use their precached paths directly, so unopened recipes do not depend on
an uncached server image-optimization request when offline.

## Inferred metadata

The PDF does not rate difficulty. The UI explicitly labels ratings as estimates:

- **Easy:** up to 20 minutes active preparation and at most five steps.
- **Medium:** the other recipes, except the more involved desserts.
- **Hard:** original recipes 153, 180, and 232, which involve cake assembly,
  careful baking, aeration, or controlled cooling, plus desserts with at least
  25 active minutes and seven steps.

The plan's meal assignments are retained for its 35 recipes. Remaining meal
types are inferred from source categories and the low-carb chapter's sections.
Main dishes are discoverable under both Lunch and Dinner.

Preparation and total time are separate. Overnight oats with five minutes of
work and six hours of waiting remain easy. Times, portions, and nutrients are
source values; the app does not infer a weight yield or recalculate nutrition.

The three newer books usually give one time without separating active work from
waiting. These records use `timeBasis: "source-unspecified"`; cards and details
say **Recipe time**, and the detail reminds readers to check the steps for
additional waiting. Times are read from the positioned page header, not the
first time mentioned in instruction text. New difficulty estimates use that
source time and step count; they are not ratings supplied by the author.

Batch yields and nutritional portions retain their original labels (loaves,
rolls, pieces, slices, grams, and millilitres). A loaf is not counted as one
nutritional serving when the book provides nutrition per slice without a slice
count: `servings` is null, with the original yield and portion labels retained.
Approximation markers and ranges such as `~1–2 g` remain visible. Missing fibre
is shown as **Not provided**, rather than invented or treated as zero.

The source occasionally contains inconsistent or incomplete instructions. For
example, international p.58 omits the eggs' quantity, fasting p.150 mentions
carrots absent from its ingredient list, and traditional p.190 mentions unlisted
vegetables. These are retained with source notes and are excluded from **I can
make it**/**Missing up to 2** assurances. Ingredients are not invented to fill
those gaps. Author-provided allergen and substitution text is retained as source
text, without deriving dietary-suitability filters from it.

Fasting p.225 disagrees on one versus two portions, and the banana bread on
fasting p.232 disagrees on its yield: six slices in the top header versus ten
beside the ingredients. Both labels are retained, the serving count stays
unknown, and the discrepancies appear in source notes.
Conversely, traditional p.180 explicitly makes 12 mici and gives nutrition for
three mici, or four servings; the batch and nutritional portions stay distinct.

## Kitchen matching

- Users explicitly select ingredient types. English and Romanian terms, with
  or without accents, find the same ingredient choices and recipe results.
- Every required ingredient must be present for **I can make it**; a partially
  matched multi-ingredient seasoning line does not count as complete.
- Source alternatives, such as quark **or** brânză de vaci, count as one option.
  Optional garlic does not block a recipe. Distinct foods such as egg whites
  and whole eggs, almond flour and almonds, or black beans and green beans
  remain distinct.
- **I have pantry basics** is off by default. Its exact list is visible in
  **Which basics?**; it includes oil, vinegar, water, salt, dried spices, and
  flavourings, not fresh herbs, fresh garlic, or lemon.
- Matching checks ingredient identity, not available weight, allergens, or
  dietary suitability. This limitation appears beside the filters. Full-batch
  ingredient amounts and original substitutions remain visible in details.
- Best match ranks ingredient coverage first, then missing count, difficulty,
  and preparation time. Explicit easy-to-hard and quickest-prep sorts are also
  available. Missing-up-to-two includes recipes with zero, one, or two missing
  ingredient types.
- Filters are temporary view state. Existing persistence keys and saved-meal
  shapes are unchanged; there is no migration.

## Validation

Automated coverage checks source records/photos, bilingual search, alternatives,
optional ingredients, exact ingredient identity, pantry basics, availability,
difficulty/time sorting, detail content, and keyboard dismissal/focus return.
Device/PWA QA should additionally check cold offline launch, touch ingredient
selection, a long recipe dialog, dark mode, and screen-reader pronunciation of
Romanian content.

### Verification on 2026-12-17

- `npm test`: 58 files, 384 tests passed, including extraction, ingredient
  matching, search relevance, source discrepancies, serving units, and dialogs.
- `python3 -m unittest discover -s scripts -p 'test_*.py'`: four importer tests
  passed, covering explicit substitutions, fraction slashes, complete alternative
  fillings, and rejecting changed duplicate pairs.
- TypeScript checking, focused ESLint, `git diff --check`, and an isolated
  production build passed. No dependencies or persistence schemas changed.
- All eight nutrition browser checks passed against that production build at
  mobile, tablet, desktop, and iPhone WebKit sizes. Development hot refresh
  interrupted initial checks, so final browser QA used the isolated build.
- Inspected actual mobile recipe details, desktop variants, and a long
  traditional recipe dialog. Screenshots are in `artifacts/browser/`.
- A fresh browser loaded only the daily nutrition log online, waited for the
  service worker, then reloaded offline. Its first visit to Suggested Recipes
  could search for and open **Turte de Crăciun cu miere**, decode its previously
  unseen photo, and read all eight ingredients and five steps, without runtime
  errors. The service-worker manifest includes all 597 photographs.
- All 634 source records have unique source/page references; all 597 catalog
  IDs and complete recipe-content signatures are distinct, with no missing or
  unused photographs. Regeneration leaves catalog, report, and image bytes and
  modification times unchanged for identical source inputs.

### Verification on 2026-12-15

- `npm test`: 57 files, 376 tests passed, including 13 recipe-specific tests.
- Focused ESLint on changed UI, logic, conversion script, and tests passed.
- `npm run build` passed with type checking and lint; final browser QA used a
  separate production build in a temporary directory to avoid the running
  development server's shared `.next` cache.
- Chromium touch emulation at 320, 375, 390, and 430 pixels, plus 768/1280-pixel
  layouts: no horizontal overflow or overlapping tabs; primary controls meet
  the 44-pixel tap target. Checked difficulty/meal filters, kitchen selection,
  empty-state recovery, per-serving versus batch details, keyboard dismissal,
  focus restoration, and dark mode.
- A separate fresh browser context loaded only the daily log online, waited for
  service-worker installation, then reloaded offline. Its first visit to
  Suggested Recipes could search, open recipe 237, read its steps, and decode
  its previously unseen photo offline.
- The service-worker manifest includes all 237 photographs and both lazy recipe
  chunks. No browser runtime errors occurred. The local-only Vercel Analytics
  script endpoint returned its expected 404; no recipe assets failed.
- Physical phone/PWA installation and screen-reader checks remain follow-ups.
