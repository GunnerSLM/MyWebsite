# Coding Standards

Judgement-call standards for code review. Mechanical invariants (rendered Poster layout and responsive geometry, reduced-motion behavior, WCAG AA contrast, light-palette lock, Contact copy-email interactions, and static deployment staging/subpath asset loading) are enforced by `npm test` (`tests/*.test.mjs`) and intentionally not repeated here.

- **Surface-aware accent and focus tokens**: Keep light-surface (`--color-canvas`, `--color-project-bg`) and dark-surface (`--color-about-bg`, `--color-contact-bg`) accent/focus tokens distinct so interactive states remain legible and visually cohesive on their actual background.
- **Shared test helpers**: Reuse `tests/helpers/poster-harness.mjs` and `tests/helpers/static-server.mjs` instead of introducing ad-hoc browser or server setup in individual test files.
- **Focused PR scope**: Do not fold unrelated uncommitted workspace files (e.g., repo setup docs or unrequested `<title>` edits) into feature PRs; commit or separate them explicitly.
- **Visual sign-off on layout changes**: Preview rendered layout changes across desktop and mobile before merging visual PRs to `main`.
