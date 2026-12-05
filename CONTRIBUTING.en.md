# Contributing to Luwen

Thanks for helping! Luwen is source-available and free for personal and non-commercial use.

- **Bugs and ideas:** open an issue with the templates. Please never attach copyrighted paper PDFs.
- **Good first issues:** an English UI (the interface is Chinese today), Linux builds, more citation styles, more AI CLIs.
- **Dev setup:** `npm install && npm start`; `npm test` runs an end-to-end test with a fake PDF and a fake AI CLI. `npm run preview` serves the same UI in a browser at http://localhost:5178.
- **Screenshots:** `node scripts/showcase/build.js /tmp/luwen-showcase` builds a demo library from a fictional paper (no network, no AI usage).
- **Code map:** see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (Chinese) — `app/lib/` is the Node backend, `app/ui/` the ES-module UI, `python/` the PDF engine.

By opening a pull request you agree that your contribution is released under this repository's licenses (PolyForm Noncommercial 1.0.0; AGPL-3.0 for `python/`) and that the author may include it in commercially licensed versions of Luwen.
