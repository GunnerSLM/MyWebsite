import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createPosterHarness } from "./helpers/poster-harness.mjs";
import { captureScreenshots } from "../tools/capture-screenshots.mjs";

const LIGHT_CANVAS_RGB = "rgb(250, 248, 245)";
const DARK_CANVAS_RGB = "rgb(22, 21, 20)";
const POSTER_CANVAS_RGB = "rgb(245, 241, 232)";

const SIX_VIEWS = [
  { label: "Overview", hashPattern: /^(?:#\/?)?$/, heading: "Overview" },
  { label: "Budget", hashPattern: /^#\/budget$/, heading: "Budget" },
  { label: "Transactions", hashPattern: /^#\/transactions$/, heading: "Transactions" },
  { label: "Accounts", hashPattern: /^#\/accounts$/, heading: "Accounts" },
  { label: "Trends", hashPattern: /^#\/trends$/, heading: "Trends" },
  { label: "Settings", hashPattern: /^#\/settings$/, heading: "Settings" },
];

let harness;

async function assertNoHorizontalOverflow(page, context) {
  const { innerWidth, scrollWidth } = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert.ok(
    scrollWidth <= innerWidth,
    `expected zero horizontal overflow on ${context}, got ${scrollWidth} > ${innerWidth}`
  );
}

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

test("clicking BudgetApp on the Poster opens the Project Demo in the same tab with slim light top bar, Back to Poster, badge, Reset Demo, and external GitHub link", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    const budgetLink = session.page.locator(".zone-projects a.project-link", {
      hasText: "BudgetApp",
    });
    await Promise.all([
      session.page.waitForURL(/\/projects\/budgetapp\/(?:index\.html)?(?:#\/?)?$/),
      budgetLink.click(),
    ]);

    await session.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();

    const topBar = session.page.getByRole("region", { name: "Project Demo bar" });
    await topBar.waitFor({ state: "visible" });

    const chrome = await topBar.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const backLink = el.querySelector('a[href="../../"]');
      const resetBtn = [...el.querySelectorAll("button")].find((btn) =>
        btn.textContent?.includes("Reset Demo")
      );
      const githubLink = el.querySelector('a[href="https://github.com/GunnerSLM/budgetapp"]');

      return {
        height: rect.height,
        backgroundColor: getComputedStyle(el).backgroundColor,
        backText: backLink?.textContent?.trim() ?? "",
        backTarget: backLink?.getAttribute("target"),
        hasInteractiveBadge: el.textContent?.includes("Interactive Demo") ?? false,
        resetText: resetBtn?.textContent?.trim() ?? "",
        githubText: githubLink?.textContent?.trim() ?? "",
        githubTarget: githubLink?.getAttribute("target"),
        githubRel: githubLink?.getAttribute("rel"),
      };
    });

    assert.ok(
      chrome.height > 0 && chrome.height <= 48,
      `expected slim top bar (<= 48px), got ${chrome.height}px`
    );
    assert.equal(chrome.backgroundColor, LIGHT_CANVAS_RGB, "expected light-palette top bar");
    assert.match(chrome.backText, /Back to Poster/, "expected Back to Poster link");
    assert.equal(chrome.backTarget, null, "Back to Poster should navigate in the same tab");
    assert.equal(chrome.hasInteractiveBadge, true, "expected Interactive Demo badge");
    assert.equal(chrome.resetText, "Reset Demo", "expected Reset Demo button");
    assert.match(chrome.githubText, /GitHub/, "expected GitHub link");
    assert.equal(chrome.githubTarget, "_blank", "GitHub link should open in a new tab");
    assert.match(chrome.githubRel ?? "", /\bnoopener\b/, "GitHub rel must include noopener");
    assert.match(chrome.githubRel ?? "", /\bnoreferrer\b/, "GitHub rel must include noreferrer");

    // Clicking Back to Poster returns to the Poster in the same tab
    await Promise.all([
      session.page.waitForURL((url) => !url.pathname.includes("/projects/budgetapp/")),
      topBar.getByRole("link", { name: /Back to Poster/i }).click(),
    ]);

    const posterHeading = await session.page.locator("#nameplate-name").textContent();
    assert.equal(posterHeading?.trim(), "GunnerSLM", "expected navigation back to the Poster");
  } finally {
    await session.close();
  }
});

test("HashRouter navigates across all six views and survives full browser reload on every route without errors", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  const pageErrors = [];
  const failedLocalResponses = [];
  session.page.on("pageerror", (err) => pageErrors.push(err.message));
  session.page.on("response", (res) => {
    if (res.url().startsWith(harness.baseUrl) && res.status() >= 400) {
      failedLocalResponses.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await session.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();

    const sidebar = session.page.locator("aside");
    for (const view of SIX_VIEWS) {
      await sidebar.getByRole("link", { name: view.label, exact: true }).click();
      await session.page.getByRole("heading", { level: 1, name: view.heading }).waitFor();

      const hashBeforeReload = await session.page.evaluate(() => window.location.hash);
      assert.match(
        hashBeforeReload,
        view.hashPattern,
        `expected hash for ${view.label} to match ${view.hashPattern}, got "${hashBeforeReload}"`
      );

      await session.page.reload({ waitUntil: "load" });
      await session.page.getByRole("heading", { level: 1, name: view.heading }).waitFor();

      const hashAfterReload = await session.page.evaluate(() => window.location.hash);
      assert.match(
        hashAfterReload,
        view.hashPattern,
        `expected hash after reload for ${view.label} to match ${view.hashPattern}, got "${hashAfterReload}"`
      );
    }

    assert.deepEqual(pageErrors, [], `expected zero page errors, got: ${pageErrors.join("; ")}`);
    assert.deepEqual(
      failedLocalResponses,
      [],
      `expected zero local 4xx/5xx responses, got: ${failedLocalResponses.join("; ")}`
    );
  } finally {
    await session.close();
  }
});

test("HashRouter deep-link and reload work under /MyWebsite/ base path with zero errors", async () => {
  const prefixedHarness = await createPosterHarness({ basePrefix: "/MyWebsite" });
  const session = await prefixedHarness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/transactions",
  });

  const pageErrors = [];
  const failedLocalResponses = [];
  session.page.on("pageerror", (err) => pageErrors.push(err.message));
  session.page.on("response", (res) => {
    if (res.url().startsWith(prefixedHarness.baseUrl) && res.status() >= 400) {
      failedLocalResponses.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await session.page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    const initialLocation = await session.page.evaluate(() => ({
      pathname: window.location.pathname,
      hash: window.location.hash,
    }));
    assert.match(
      initialLocation.pathname,
      /^\/MyWebsite\/projects\/budgetapp\/(?:index\.html)?$/,
      `expected /MyWebsite/projects/budgetapp/ pathname, got "${initialLocation.pathname}"`
    );
    assert.equal(initialLocation.hash, "#/transactions");

    // Reload directly on deep-linked hash route under /MyWebsite/
    await session.page.reload({ waitUntil: "load" });
    await session.page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    assert.equal(await session.page.evaluate(() => window.location.hash), "#/transactions");

    // Navigate to another route and reload again
    await session.page.locator("aside").getByRole("link", { name: "Settings", exact: true }).click();
    await session.page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
    await session.page.reload({ waitUntil: "load" });
    await session.page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
    assert.equal(await session.page.evaluate(() => window.location.hash), "#/settings");

    // Back to Poster resolves cleanly under /MyWebsite/
    const topBar = session.page.getByRole("region", { name: "Project Demo bar" });
    await Promise.all([
      session.page.waitForURL((url) => url.pathname === "/MyWebsite/" || url.pathname === "/MyWebsite/index.html"),
      topBar.getByRole("link", { name: /Back to Poster/i }).click(),
    ]);
    assert.equal(
      (await session.page.locator("#nameplate-name").textContent())?.trim(),
      "GunnerSLM"
    );

    assert.deepEqual(pageErrors, [], `expected zero page errors, got: ${pageErrors.join("; ")}`);
    assert.deepEqual(
      failedLocalResponses,
      [],
      `expected zero local 4xx/5xx responses under /MyWebsite/, got: ${failedLocalResponses.join("; ")}`
    );
  } finally {
    await session.close();
    await prefixedHarness.close();
  }
});

test("Reset Demo restores fresh sample state and announces confirmation", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/transactions",
  });

  try {
    await session.page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();

    // Create a recognizable transaction via Quick-Add so we can verify Reset Demo removes it
    await session.page.locator("aside").getByRole("button", { name: /Add Transaction/i }).click();
    const dialog = session.page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByLabel(/Amount/i).fill("42.50");
    await dialog.getByLabel(/Merchant|Payee|Description/i).first().fill("Reset Sentinel Coffee");
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });

    await session.page.getByText("Reset Sentinel Coffee").first().waitFor({ state: "visible" });

    // Click Reset Demo in the top bar
    const topBar = session.page.getByRole("region", { name: "Project Demo bar" });
    await topBar.getByRole("button", { name: /Reset Demo/i }).click();

    await session.page
      .getByText("Demo data reset to fresh 12-month sample.")
      .waitFor({ state: "visible" });

    await session.page.getByText("Reset Sentinel Coffee").waitFor({ state: "hidden" });
    assert.equal(
      await session.page.getByText("Reset Sentinel Coffee").count(),
      0,
      "expected Reset Demo to remove user-created transactions and restore the fresh seed"
    );
  } finally {
    await session.close();
  }
});

test("dark/light theme toggle works in-session without touching localStorage, resets to light on reload and bfcache restore, and keeps top bar and Poster light", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    await session.page
      .getByRole("region", { name: "Project Demo bar" })
      .waitFor({ state: "visible" });

    const readThemeState = () =>
      session.page.evaluate(() => {
        const topBar = document.querySelector('[data-demo-top-bar="true"]');
        return {
          isDarkClass: document.documentElement.classList.contains("dark"),
          bodyBg: getComputedStyle(document.body).backgroundColor,
          topBarBg: getComputedStyle(topBar).backgroundColor,
          storedTheme: window.localStorage.getItem("budgetapp-theme"),
          storedDemoState: window.localStorage.getItem("budgetapp-demo-state-v1"),
        };
      });

    const light = await readThemeState();
    assert.equal(light.isDarkClass, false, "expected demo to start in light mode");
    assert.equal(light.bodyBg, LIGHT_CANVAS_RGB, "expected light BudgetApp canvas");
    assert.equal(light.topBarBg, LIGHT_CANVAS_RGB, "expected light top bar");
    assert.equal(light.storedTheme, null, "demo must not write budgetapp-theme to localStorage");
    assert.equal(
      light.storedDemoState,
      null,
      "demo must not write budgetapp-demo-state-v1 to localStorage"
    );

    // Toggle to dark mode via visible desktop sidebar control
    await session.page.locator("[data-theme-toggle]:visible").click();
    const dark = await readThemeState();
    assert.equal(dark.isDarkClass, true, "expected dark class on documentElement");
    assert.equal(dark.bodyBg, DARK_CANVAS_RGB, "expected dark BudgetApp canvas (#161514)");
    assert.equal(
      dark.topBarBg,
      LIGHT_CANVAS_RGB,
      "expected Project Demo top bar to remain light-locked in dark mode"
    );
    assert.equal(dark.storedTheme, null, "demo theme toggle must not write to localStorage");
    assert.equal(dark.storedDemoState, null, "demo mutations must not write to localStorage");

    // Simulated bfcache restore resets dark mode back to default light
    await session.page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await session.page.waitForFunction(
      () => !document.documentElement.classList.contains("dark")
    );
    const afterBfcache = await readThemeState();
    assert.equal(afterBfcache.isDarkClass, false, "expected bfcache restore to reset theme to light");
    assert.equal(afterBfcache.bodyBg, LIGHT_CANVAS_RGB);
    assert.equal(
      await session.page.getByText("Demo data reset to fresh 12-month sample.").count(),
      0,
      "expected bfcache restore to reset silently without a toast"
    );

    // Toggle dark again and also plant stale localStorage keys from older visits
    await session.page.locator("[data-theme-toggle]:visible").click();
    assert.equal((await readThemeState()).isDarkClass, true);
    await session.page.evaluate(() => {
      window.localStorage.setItem("budgetapp-theme", "dark");
    });

    // Reload resets to light mode and ignores any stale localStorage theme
    await session.page.reload({ waitUntil: "load" });
    await session.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    await session.page
      .getByRole("region", { name: "Project Demo bar" })
      .waitFor({ state: "visible" });
    const afterReload = await readThemeState();
    assert.equal(afterReload.isDarkClass, false, "expected reload to reset theme to light");
    assert.equal(afterReload.bodyBg, LIGHT_CANVAS_RGB);
    assert.equal(afterReload.topBarBg, LIGHT_CANVAS_RGB);

    // Toggle dark again, leave via Back to Poster, and verify Poster stays light AND re-entering resets to light
    await session.page.locator("[data-theme-toggle]:visible").click();
    assert.equal((await readThemeState()).isDarkClass, true);

    const topBar = session.page.getByRole("region", { name: "Project Demo bar" });
    await Promise.all([
      session.page.waitForURL((url) => !url.pathname.includes("/projects/budgetapp/")),
      topBar.getByRole("link", { name: /Back to Poster/i }).click(),
    ]);

    const posterState = await session.page.evaluate(() => ({
      isDarkClass: document.documentElement.classList.contains("dark"),
      posterBg: getComputedStyle(document.querySelector(".poster")).backgroundColor,
    }));
    assert.equal(posterState.isDarkClass, false, "Poster must not inherit BudgetApp dark class");
    assert.equal(
      posterState.posterBg,
      POSTER_CANVAS_RGB,
      "Poster must remain locked to its light editorial palette"
    );

    // Re-entering BudgetApp starts in light mode again
    await Promise.all([
      session.page.waitForURL(/\/projects\/budgetapp\/(?:index\.html)?(?:#\/?)?$/),
      session.page.locator(".zone-projects a.project-link", { hasText: "BudgetApp" }).click(),
    ]);
    await session.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    await session.page
      .getByRole("region", { name: "Project Demo bar" })
      .waitFor({ state: "visible" });
    const afterReentry = await readThemeState();
    assert.equal(afterReentry.isDarkClass, false, "expected leave/return to reset theme to light");
    assert.equal(afterReentry.bodyBg, LIGHT_CANVAS_RGB);
  } finally {
    await session.close();
  }
});

test("desktop sidebar and mobile bottom-bar/More-sheet layouts work cleanly with zero horizontal overflow", async () => {
  // 1. Desktop sidebar layout
  const desktop = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });
  try {
    await desktop.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    assert.equal(
      await desktop.page.locator("aside").isVisible(),
      true,
      "expected desktop sidebar to be visible at 1440px"
    );
    assert.equal(
      await desktop.page.getByRole("navigation", { name: "Mobile navigation" }).isVisible(),
      false,
      "expected mobile bottom bar to be hidden on desktop"
    );

    for (const themeLabel of ["light", "dark"]) {
      await assertNoHorizontalOverflow(desktop.page, `desktop (${themeLabel})`);
      if (themeLabel === "light") {
        await desktop.page.locator("[data-theme-toggle]:visible").click();
      }
    }
  } finally {
    await desktop.close();
  }

  // 2. Mobile bottom-bar and More-sheet layout across all six views
  const mobile = await harness.openPoster({
    viewport: "mobile",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });
  try {
    await mobile.page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    assert.equal(
      await mobile.page.locator("aside").isVisible(),
      false,
      "expected desktop sidebar to be hidden on mobile"
    );

    const mobileNav = mobile.page.getByRole("navigation", { name: "Mobile navigation" });
    assert.equal(await mobileNav.isVisible(), true, "expected mobile bottom bar to be visible");
    await assertNoHorizontalOverflow(mobile.page, "mobile Overview");

    // Navigate via bottom bar tabs
    for (const item of ["Budget", "Transactions"]) {
      await mobileNav.getByRole("link", { name: item }).click();
      await mobile.page.getByRole("heading", { level: 1, name: item }).waitFor();
      await assertNoHorizontalOverflow(mobile.page, `mobile ${item}`);
    }

    // Navigate via More sheet (Accounts, Trends, Settings)
    for (const item of ["Accounts", "Trends", "Settings"]) {
      await mobileNav.getByRole("button", { name: "More" }).click();
      const moreNav = mobile.page.getByRole("navigation", { name: "More navigation" });
      await moreNav.waitFor({ state: "visible" });
      await moreNav.getByRole("link", { name: item }).click();
      await mobile.page.getByRole("heading", { level: 1, name: item }).waitFor();
      await moreNav.waitFor({ state: "hidden" });
      await assertNoHorizontalOverflow(mobile.page, `mobile ${item}`);
    }

    // Toggle dark mode from mobile More sheet and verify theme isolation + zero overflow
    await mobile.page
      .getByRole("region", { name: "Project Demo bar" })
      .waitFor({ state: "visible" });
    await mobileNav.getByRole("button", { name: "More" }).click();
    const mobileThemeToggle = mobile.page.locator("[data-theme-toggle]:visible");
    await mobileThemeToggle.waitFor({ state: "visible" });
    await mobileThemeToggle.click();
    await mobile.page.keyboard.press("Escape");
    await mobileThemeToggle.waitFor({ state: "hidden" });

    const mobileDarkState = await mobile.page.evaluate(() => ({
      isDark: document.documentElement.classList.contains("dark"),
      bodyBg: getComputedStyle(document.body).backgroundColor,
      topBarBg: getComputedStyle(document.querySelector('[data-demo-top-bar="true"]'))
        .backgroundColor,
    }));
    assert.equal(mobileDarkState.isDark, true, "expected dark mode active on mobile");
    assert.equal(mobileDarkState.bodyBg, DARK_CANVAS_RGB);
    assert.equal(mobileDarkState.topBarBg, LIGHT_CANVAS_RGB);
    await assertNoHorizontalOverflow(mobile.page, "mobile dark mode");
  } finally {
    await mobile.close();
  }
});

test("screenshot capture tool produces light and dark screenshots for Poster and BudgetApp on desktop and mobile", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "website-shots-"));
  try {
    await captureScreenshots({ outDir: tempDir, blockExternal: true, silent: true });

    const expectedFiles = [
      "desktop.png",
      "mobile.png",
      "budgetapp-desktop-light.png",
      "budgetapp-desktop-dark.png",
      "budgetapp-mobile-light.png",
      "budgetapp-mobile-dark.png",
    ];

    for (const fileName of expectedFiles) {
      const info = await stat(path.join(tempDir, fileName));
      assert.ok(info.size > 0, `expected non-empty screenshot ${fileName}`);
    }

    const [desktopLight, desktopDark, mobileLight, mobileDark] = await Promise.all([
      readFile(path.join(tempDir, "budgetapp-desktop-light.png")),
      readFile(path.join(tempDir, "budgetapp-desktop-dark.png")),
      readFile(path.join(tempDir, "budgetapp-mobile-light.png")),
      readFile(path.join(tempDir, "budgetapp-mobile-dark.png")),
    ]);

    assert.equal(
      desktopLight.equals(desktopDark),
      false,
      "expected desktop dark screenshot to differ from light screenshot"
    );
    assert.equal(
      mobileLight.equals(mobileDark),
      false,
      "expected mobile dark screenshot to differ from light screenshot"
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
