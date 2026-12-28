# Coding Standards

Judgement-call standards for code review. Mechanical invariants (token hygiene, zero hardcoded hex/`clamp()` in `styles/main.css`, reduced-motion block ordering, WCAG contrast, relative asset paths) are enforced by `npm test` (`tests/*.test.mjs`) and intentionally not repeated here.

- **Surface-aware accent and focus tokens**: Keep light-surface (`--color-canvas`, `--color-project-bg`) and dark-surface (`--color-about-bg`, `--color-contact-bg`) accent/focus tokens distinct so interactive states remain legible and visually cohesive on their actual background.
- **Shared test helpers**: Reuse `tests/helpers/css-rules.mjs` and `tests/helpers/static-server.mjs` instead of introducing inline CSS-block regexes or ad-hoc server setup in individual test files.
- **Focused PR scope**: Do not fold unrelated uncommitted workspace files (e.g., repo setup docs or unrequested `<title>` edits) into feature PRs; commit or separate them explicitly.
- **Visual sign-off on layout changes**: Preview rendered layout changes across desktop and mobile before merging visual PRs to `main`.
