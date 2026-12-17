# Local exercise demonstrations

The exercise catalog in `public/json/exercises.json` includes local image paths
and dimensions for every bundled exercise. How to dialogs use those paths
directly, including for customized exercises linked through `sourceName`.
Images are bundled assets, not user records, so storage keys and backup shapes
are unchanged. Custom exercises without a linked source have no stock image.

## Source and import

- Source: <https://github.com/wrkout/exercises.json>, commit
  `5994bea047eee4d39a2c0872be3dd8fdd258ba31`.
- All 873 exercise names match the supplied local checkout exactly, ignoring
  case. Its 1,746 JPEGs become 1,721 unique local WebP files; 25 repeated source
  images share the same asset. Identical frames within one exercise appear once.
- Original photos are resized proportionally to fit within 640 × 640 pixels,
  without enlargement, at WebP quality 76. The collection decreases from
  94.1 MiB to 34.0 MiB. The UI shows the full image without cropping the pose.
- The source's Unlicense is retained at
  `public/licenses/wrkout-exercises.txt`; the existing Credits page links to
  the source repository and identifies its license.
- `data/exercises/image-import.json` retains the source revision, original
  paths and hashes, output hashes/dimensions, conversion versions, and totals.
  This audit file is not imported into the client bundle.

To regenerate from a local Git checkout:

```sh
npm run exercises:images -- /path/to/exercises.json
```

The importer reads the checkout without modifying it or downloading anything.
Each used source JSON, JPEG, and license must match the checkout's HEAD Git
blob. Missing exercises or images fail the import. Output filenames derive from
source image content, with collision checks. Existing names, IDs, instructions,
muscles, and equipment are preserved. No new runtime dependency is needed:
conversion uses the same Sharp installation as the recipe importer.

Files are written only when their bytes change. The exercise catalog is
published after all referenced photos have been converted successfully.

## Offline behavior

The existing PWA configuration precaches local public assets, including these
WebPs, the license, and the exercise JSON. Demonstrations use `unoptimized`
Next Images so an unopened exercise does not require an uncached
`/_next/image` request. The GitHub image-domain configuration is removed.

Installation requires an initial connection and enough cache space for these
assets, in addition to the existing app and recipe photographs. Once cached,
exercise images do not require GitHub or another network service. Failed image
loads show a readable message while retaining the exercise instructions.

### Updating an installed app

An older installed service worker can retain the catalog from before image
references were added. Rebuilding on Vercel does not clear that device cache.
At build time, `next.config.ts` hashes the catalog contents and exposes the
version to the exercise loader. The loader requests
`/json/exercises.json?catalogVersion=<content hash>`, so an older worker misses
its previous cache entry and retrieves the current catalog online.

The updated worker ignores this specific parameter when matching its precache,
so the same request continues to work offline after installation. Future catalog
changes automatically produce a new version. Temporary failed requests remain
retryable instead of permanently caching an empty library for the app session.
No workout records, custom exercises, storage keys, or backups are reset.

## Verification on 2026-12-17

- All 873 exercises retain their original names, instructions, muscle groups,
  equipment, and other metadata. Only image references are added to the catalog.
- `npm test`: 60 files, 389 tests passed. Image checks verify coverage, duplicate
  handling, every WebP's dimensions and SHA-256, license integrity, and renamed
  exercise inheritance without persisting image metadata in user storage.
  Catalog checks cover bypassing old cached metadata and retrying failed loads.
- TypeScript, focused ESLint, `git diff --check`, and a separate production build
  passed. The existing Google Fonts fetch failed temporarily; retrying the
  unmodified build succeeded.
- Twelve exercise-image Playwright cases passed at mobile, tablet, desktop, and
  iPhone WebKit sizes. They check versioned catalog requests, local URLs,
  full-frame carousel navigation, 44-pixel controls, renamed exercises, and
  readable image-error fallbacks. The existing 16 nutrition and workout viewport
  browser cases also passed (28 total).
- The production service-worker manifest includes all 1,721 unique exercise
  images and the exercise JSON. A fresh browser visited only the exercise
  library online, waited for installation, then reloaded offline. It opened
  **Zottman Curl** for the first time, decoded both images, and displayed all
  eight instructions without runtime errors; cache inspection confirmed all
  1,721 images were present.
- A separate upgrade check kept a legacy service worker controlling the app and
  returning an image-free catalog at the original URL. The new versioned request
  loaded both **3/4 Sit-Up** images while a saved workout remained byte-for-byte
  unchanged. With the updated production worker installed, the versioned request
  also loaded both **Zottman Curl** images and eight instructions after an offline
  reload, with no runtime errors.
- Inspected actual mobile and desktop screenshots in `artifacts/browser/`.
  Re-running the importer reproduced identical bytes without rewriting files.
