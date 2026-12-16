# Font Optimization & Subsetting

## Summary

- **`Khand` (`apps/web/public/fonts/`):** Only `BrandName` in `apps/web/src/ui/Logo.tsx` uses `.font-khand font-bold` (`weight: 700 800`, rendering `"संचय"` / `"Sanchay"`).
  - Removed unused `khand-regular.woff2` (`94,168 B`) and `khand-semibold.woff2` (`99,336 B`) and their `@font-face` blocks in `apps/web/src/index.css`.
  - Subsetted `khand-bold.woff2` from `98,260 B` (`96.0 KB`) to `8,828 B` (`8.6 KB`).
  - Total Khand font footprint dropped from **`291,764 B` (`284.9 KB`)** to **`8,828 B` (`8.6 KB`)** (`-97%`), keeping `'Noto Sans Devanagari'` + system sans fallback in `.font-khand` and `.font-cinzel`.
- **`@fontsource/noto-sans-devanagari`:** Already imported selectively per weight (`400`, `500`, `600`, `700`) via direct `.woff2` `devanagari` subset URLs in `apps/web/src/index.css` (no `all.css`, no legacy `.woff`, no non-Devanagari subsets). Total across the 4 weights in `dist/assets`: `209.41 kB` (`49.84 + 52.96 + 53.30 + 53.31`), loaded lazily on demand by CSS (`font-display: swap`) only when Devanagari characters render.

## Reproducible Subsetting Command

Requires Python `fonttools` + `brotli` (`python -m pip install --user fonttools brotli`):

```bash
python -m fontTools.subset apps/web/public/fonts/khand-bold.woff2 \
  --output-file="apps/web/public/fonts/khand-bold.subset.woff2" \
  --flavor=woff2 \
  --unicodes="U+0020-007E,U+0902,U+091A,U+092F,U+0938,U+200C-200D,U+20B9" \
  --layout-features="*"
```
