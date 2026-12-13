# Apartment analyzer

Buy-vs-rent model and analysis cases for Copenhagen flats. See README.md for the code layout.

- When the owner sends sales brochures (salgsopstillinger) or reports, or asks for an analysis or an
  information sheet, follow `docs/brochure-analysis.md` step by step.
- This repository is public. Real brochures, reports, sheets, addresses and figures go in `private/`
  (git-ignored) and are never committed. Tests use made-up data only.
- After changing the source: `npm test` and `npm run build` (the built `dist/` is committed).
