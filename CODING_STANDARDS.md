# Coding Standards

Judgement-call standards for code review. Mechanical invariants are enforced by `npm test` and intentionally not repeated here.

- **Surface-aware accent and focus tokens**: Keep light-surface (`--color-canvas`, `--color-project-bg`) and dark-surface (`--color-about-bg`, `--color-contact-bg`) accent/focus tokens distinct so interactive states remain legible and visually cohesive on their actual background.
- **Shared test helpers**: Reuse `tests/helpers/` (`poster-harness.mjs`, `static-server.mjs`, `contrast.mjs`) instead of duplicating browser, server, or WCAG contrast helpers in individual test files.
- **Focused PR scope**: Do not fold unrelated uncommitted workspace files (e.g., repo setup docs or unrequested `<title>` edits) into feature PRs; commit or separate them explicitly.
- **Visual sign-off on layout changes**: Run `npm run preview:shots` and inspect the rendered Poster and Project Demo screenshots across desktop and mobile (light and dark) before merging visual PRs.
