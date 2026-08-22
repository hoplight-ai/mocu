# Mocu

Mocu is an offline-first medication-safety app for a pet sitter: one self-contained HTML page that walks whoever is at the house through a diabetic cat's insulin routine — food first, then the shot, with the dose control physically absent from the page until a food entry is saved, because a warning can be tapped past and a missing button cannot. It carries a coverage calendar, a dose log a vet can print, an illustrated injection guide, and emergency instructions, and a service worker keeps all of it working with no signal. This public version is a **template**: every contact, phone number, address and date is an obvious placeholder (`555-01XX`, "Sitter A", "Vet Clinic (example)") — edit `mocu-sitter-app.html` for your own pet and people. The optional backend is one Supabase table (`supabase/migrations/`) behind one edge route (`api/mocu-log.js`); without it the page still works, logging to localStorage and syncing later.

## Run it

Serve the folder with any static file server and open `mocu-sitter-app.html`. Gates: `node scripts/ci-check.mjs` (the page parses and its assets exist) and `node scripts/leak-check.mjs` (no personal data lands in this repo — it is the public mirror of a private household app, and the scrub must hold).

## A note on the figures

The images in `figures/` are diagrams from the Semglee insulin-pen patient leaflet, included so the injection guide is followable. They are not covered by this repo's MIT license.

## License

MIT (code and text, excluding `figures/`) — see [LICENSE](LICENSE).
