# Standalone Static Project Demos

Build **Project Demo** pages (starting with `projects/budgetapp/`) as self-contained, zero-build static HTML, CSS, and JavaScript inside this repository, backed by seeded client-side state in `localStorage` with a reset control. Because this site is deployed as pure static files on GitHub Pages with no backend or bundler, standalone demos keep builds instant, avoid cross-repo version coupling, and let visitors try a **Project** directly in the browser without requiring a hosted server.

## Considered Options

- **Bundle the real upstream client SPA (`@budgetapp/client`) with a mocked in-browser API**: Rejected to avoid introducing a frontend build pipeline into `MyWebsite`, maintaining a mock API adapter in sync with upstream schema changes, and shipping a heavy bundle for a portfolio preview.
- **Embed an `<iframe>` to a separately hosted live instance**: Rejected because it requires provisioning, securing, and maintaining an always-on external backend server and database.
