# Static HTML for Featured Projects

Author the **Featured Projects** (up to three **Project** items) directly as static semantic HTML in `index.html` rather than rendering them from a JavaScript data module. Because the **Poster** intentionally caps the showcase at up to three curated items that change infrequently, static HTML keeps initial paint instant, preserves zero-JS rendering, and avoids unnecessary runtime code.

## Considered Options

- **JavaScript data module (`scripts/projects.js`)**: Rejected for now to avoid extra runtime indirection for up to three fixed **Project** items. Worth revisiting if **Featured Projects** later needs frequent updates, dynamic GitHub metadata, or rotation from a larger pool of projects—migrating the static list items to a data-driven renderer is straightforward.
