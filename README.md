<img src="assets/icon.svg" width="64" height="64" alt="">

# GunnerSLM

Personal website hosted on GitHub Pages: **[gunnerslm.github.io/MyWebsite](https://gunnerslm.github.io/MyWebsite/)**

## Overview

- **Poster** (`index.html`): A single-viewport geometric editorial composition presenting the Nameplate, Portrait, Featured Projects, About, and Contact zones.
- **BudgetApp Project Demo** (`projects/budgetapp/`): A self-contained, ephemeral interactive Project Demo for [BudgetApp](https://gunnerslm.github.io/MyWebsite/projects/budgetapp/) that runs directly in the browser and resets to a fresh state on every visit or reload.

## Local Development

This is a zero-build static site—open `index.html` directly or serve the repository root with any static file server (for example, `npx serve .` or `python -m http.server`).

Run the test suite (CSS lint + Playwright checks):

```sh
npm install
npm test
```

To rebuild and sync the vendored BudgetApp Project Demo bundle from an upstream checkout, run `npm run sync:budgetapp-demo`.
