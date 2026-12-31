# Upstream SPA Project Demo Bundles

Build interactive **Project Demo** pages (starting with `projects/budgetapp/`) directly from the upstream **Project**'s real frontend SPA (`@budgetapp/client` in `VITE_DEMO_MODE`) backed by a pure TypeScript in-memory mock API with no browser storage persistence, and commit the compiled static bundle into `projects/<slug>/` via a local sync script (`npm run sync:budgetapp-demo`). This keeps the demo visually and behaviorally faithful to the real app while preserving `MyWebsite` as a zero-build static site on GitHub Pages with no cross-repo CI coupling.

## Considered Options

- **Hand-written standalone vanilla HTML/CSS/JS demos in `MyWebsite` (former ADR-0002)**: We tried this first and dropped it because re-implementing the app's layout chrome, charts, drawers, and domain workflows in vanilla JS drifted quickly and stopped feeling representative of the real BudgetApp.
- **Build the upstream SPA inside `MyWebsite` CI via submodule or multi-repo checkout**: Rejected to avoid coupling `MyWebsite` builds, GitHub Pages deployment, and local Playwright tests to checking out and building an external repository.
- **Run SQLite in the browser via WASM (`sql.js`)**: Rejected to avoid a heavy WASM startup payload and refactoring the Node/SQLite (`better-sqlite3`) backend services when a lightweight TypeScript mock engine reusing `@budgetapp/shared` covers all client endpoints.
- **Embed an `<iframe>` to a separately hosted live instance**: Rejected because it requires provisioning, securing, and maintaining an always-on external server and database.

## Consequences

- Demo builds use `HashRouter` and `base: './'` (with service worker registration disabled) so navigation and reloads work identically at `/` and `/MyWebsite/projects/budgetapp/`.
- Demo state (including user preferences like theme) is strictly in-memory per visit—never read from or written to `localStorage`—and resets on page reload, navigation away, `bfcache` restore (`pageshow` with `event.persisted`), or clicking **Reset Demo**.
- Updating a synced **Project Demo** requires running the local sync script and committing the refreshed static bundle in `MyWebsite`.
- When authoring or updating Playwright E2E tests for a synced **Project Demo**, inspect the unminified upstream source (`$BUDGETAPP_DIR/client/src/`) for accessible roles and labels rather than probing the compiled bundle.
