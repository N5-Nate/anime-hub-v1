# MUGENATE brand asset integration contract

This document is the implementation checklist for the approved raster asset pack. The pack is added manually to this draft branch by the repository owner; code integration and validation happen after the files are present.

## Target location

`assets/brand/`

Keep the supplied filenames unchanged:

| File | Intended use |
| --- | --- |
| `mugenate-emblem-transparent.png` | Header/compact emblem and standalone brand mark |
| `mugenate-wordmark-transparent.png` | Wordmark in the desktop and tablet brand lockups |
| `mugenate-app-icon-1024.png` | High-resolution app-icon master/reference |
| `pwa-icon-512.png` | 512 px PWA icon |
| `pwa-icon-192.png` | 192 px PWA icon |
| `apple-touch-icon-180.png` | iOS/iPadOS home-screen icon |
| `favicon-64.png` | 64 px browser favicon |
| `favicon-32.png` | 32 px browser favicon |
| `mugenate-brand-preview.jpg` | Brand review/reference only; not a substitute for individual production assets |
| `approved-design-reference.png` | Approved visual reference only; do not display as a production logo |

The upload pack also contains `README.txt`. Keep it in the folder as the source asset inventory.

## Integration rules

1. Use the supplied artwork exactly. Do not redraw, regenerate, recolour, crop destructively, or approximate the emblem or wordmark.
2. Build responsive lockups from the supplied transparent emblem and wordmark: full horizontal signature on desktop; proportionally adapted horizontal/stacked treatment on tablet; vertical lockup on iPhone. Keep the compact header mark legible at small sizes.
3. Use the dedicated PWA, Apple touch and favicon exports for their matching platform declarations. Do not stretch one small icon into every size.
4. Update `index.html`, `manifest.webmanifest` and the service-worker precache list together. Bump the service-worker cache key once all referenced files exist, so cache installation cannot fail on a missing asset.
5. Preserve accessible names/alt text and provide sensible dimensions/aspect-ratio constraints to avoid layout shift.
6. Keep the showcase and approved reference images out of the actual app icon and logo slots.
7. The supplied masters are raster PNG/JPG. Do not claim that editable SVG/vector masters were supplied; keep the existing SVG only as a temporary fallback until the raster replacements are wired.
8. Preserve existing Supabase, authentication, user collection, local-storage and service-worker cache namespace identifiers. The legacy `anime-hub-` identifiers are implementation keys, not visible branding; changing them risks breaking existing installs or user data.
9. Do not merge or deploy this draft as part of asset integration.

## Post-upload verification gate

- Confirm the exact expected filenames and inspect image dimensions, alpha/transparency and file integrity.
- Confirm all image requests resolve from the GitHub Pages project subpath.
- Confirm there are no remaining visible AH marks or old placeholder icons.
- Verify desktop, tablet, iPhone browser and installed PWA lockups, including safe-area/header/navigation spacing.
- Verify the manifest icons and Apple touch icon are the intended files and the service worker precaches every referenced asset.
- Run the complete browser, responsive, theme, catalogue and role-infrastructure workflows.
- Inspect the installed iPhone app after a full close/reopen and service-worker update. Automated browser checks do not replace this physical-device visual check.
