import test from "node:test";
import assert from "node:assert/strict";

import { createPosterHarness } from "./helpers/poster-harness.mjs";

let harness;

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

function parseRgb(cssColor) {
  const match = cssColor.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  assert.ok(match, `expected computed rgb()/rgba() color, got "${cssColor}"`);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  assert.equal(alpha, 1, `expected opaque computed color for contrast calculation, got "${cssColor}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgCss, bgCss) {
  const l1 = relativeLuminance(parseRgb(fgCss));
  const l2 = relativeLuminance(parseRgb(bgCss));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test("clicking BudgetApp on the Poster opens the Project Demo in the same tab, Back to Poster returns, and GitHub links externally", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    const budgetLink = session.page.locator('.zone-projects a.project-link', {
      hasText: "BudgetApp",
    });
    await Promise.all([
      session.page.waitForURL(/\/projects\/budgetapp\/$/),
      budgetLink.click(),
    ]);

    const demoChrome = await session.page.evaluate(() => {
      const topbar = document.querySelector(".demo-topbar");
      const backLink = topbar?.querySelector('a[href="../../"]');
      const badge = topbar?.querySelector(".demo-badge");
      const resetBtn = topbar?.querySelector("[data-reset-demo]");
      const githubLink = topbar?.querySelector('a[href="https://github.com/GunnerSLM/budgetapp"]');

      return {
        hasTopbar: Boolean(topbar),
        backText: backLink?.textContent.trim() ?? "",
        backTarget: backLink?.getAttribute("target"),
        badgeText: badge?.textContent.trim() ?? "",
        resetText: resetBtn?.textContent.trim() ?? "",
        githubText: githubLink?.textContent.trim() ?? "",
        githubTarget: githubLink?.getAttribute("target"),
        githubRel: githubLink?.getAttribute("rel"),
      };
    });

    assert.equal(demoChrome.hasTopbar, true, "expected slim editorial top bar");
    assert.match(demoChrome.backText, /Back to Poster/, "expected ← Back to Poster link");
    assert.equal(demoChrome.backTarget, null, "Back to Poster should navigate in the same tab");
    assert.ok(demoChrome.badgeText.length > 0, "expected demo badge in top bar");
    assert.equal(demoChrome.resetText, "Reset Demo", "expected Reset Demo button in top bar");
    assert.match(demoChrome.githubText, /GitHub/, "expected GitHub ↗ link in top bar");
    assert.equal(demoChrome.githubTarget, "_blank", "GitHub link should open in a new tab");
    assert.match(demoChrome.githubRel ?? "", /\bnoopener\b/, "GitHub link rel must include noopener");
    assert.match(demoChrome.githubRel ?? "", /\bnoreferrer\b/, "GitHub link rel must include noreferrer");

    // Clicking ← Back to Poster returns to the Poster in the same tab
    await Promise.all([
      session.page.waitForURL((url) => !url.pathname.includes("/projects/budgetapp/")),
      session.page.locator('.demo-topbar a[href="../../"]').click(),
    ]);

    const posterHeading = await session.page.locator("#nameplate-name").textContent();
    assert.equal(posterHeading?.trim(), "Gunner", "expected navigation back to the Poster");
  } finally {
    await session.close();
  }
});

test("Project Demo theme toggle switches workspace between light and dark, persists in localStorage, and leaves the Poster light palette locked", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const readColors = () =>
      session.page.evaluate(() => {
        const topbar = document.querySelector(".demo-topbar");
        const workspace = document.querySelector(".demo-workspace");
        const toggle = document.querySelector("[data-theme-toggle]");
        return {
          topbarBg: getComputedStyle(topbar).backgroundColor,
          workspaceTheme: workspace.getAttribute("data-theme"),
          workspaceBg: getComputedStyle(workspace).backgroundColor,
          workspaceInk: getComputedStyle(workspace).color,
          togglePressed: toggle?.getAttribute("aria-pressed"),
          storedTheme: window.localStorage.getItem("budgetapp-demo-theme"),
        };
      });

    const initial = await readColors();
    assert.equal(initial.topbarBg, "rgb(245, 241, 232)", "top bar matches Poster canvas (#F5F1E8)");
    assert.equal(initial.workspaceTheme, "light", "workspace starts in light theme");
    assert.equal(initial.workspaceBg, "rgb(250, 248, 245)", "light workspace uses BudgetApp canvas (#faf8f5)");
    assert.equal(initial.togglePressed, "false", "theme toggle starts unpressed in light mode");

    // Toggle to dark mode
    await session.page.locator("[data-theme-toggle]").click();
    const dark = await readColors();
    assert.equal(dark.topbarBg, "rgb(245, 241, 232)", "top bar stays locked to Poster editorial canvas");
    assert.equal(dark.workspaceTheme, "dark", "workspace switches to dark theme");
    assert.equal(dark.workspaceBg, "rgb(22, 21, 20)", "dark workspace uses BudgetApp dark canvas (#161514)");
    assert.equal(dark.togglePressed, "true", "theme toggle reports aria-pressed=true in dark mode");
    assert.equal(dark.storedTheme, "dark", "dark theme choice persists in localStorage");

    // Reloading preserves dark theme in the Project Demo
    await session.page.reload({ waitUntil: "load" });
    const afterReload = await readColors();
    assert.equal(afterReload.workspaceTheme, "dark", "dark theme persists across page reload");
    assert.equal(afterReload.workspaceBg, "rgb(22, 21, 20)");
    assert.equal(afterReload.togglePressed, "true");

    // Navigating back to the Poster keeps the Poster locked to its light palette
    await Promise.all([
      session.page.waitForURL((url) => !url.pathname.includes("/projects/budgetapp/")),
      session.page.locator('.demo-topbar a[href="../../"]').click(),
    ]);
    const posterBg = await session.page.evaluate(
      () => getComputedStyle(document.querySelector(".poster")).backgroundColor
    );
    assert.equal(
      posterBg,
      "rgb(245, 241, 232)",
      "Poster remains locked to its light editorial palette even when demo is set to dark"
    );
  } finally {
    await session.close();
  }
});

test("Project Demo exposes accessible, keyboard-operable Overview, Budget, and Transactions tabs plus Reset Demo control", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const readTabsState = () =>
      session.page.evaluate(() => {
        const tablist = document.querySelector('[role="tablist"]');
        const tabs = [...document.querySelectorAll('[role="tab"]')].map((tab) => ({
          id: tab.id,
          label: tab.textContent.trim(),
          selected: tab.getAttribute("aria-selected"),
          controls: tab.getAttribute("aria-controls"),
          tabIndex: tab.tabIndex,
          focused: document.activeElement === tab,
        }));
        const panels = [...document.querySelectorAll('[role="tabpanel"]')].map((panel) => ({
          id: panel.id,
          labelledBy: panel.getAttribute("aria-labelledby"),
          hidden: panel.hidden,
        }));
        return {
          hasTablist: Boolean(tablist),
          tabs,
          panels,
        };
      });

    const initial = await readTabsState();
    assert.equal(initial.hasTablist, true, "expected role=tablist container");
    assert.deepEqual(
      initial.tabs.map((t) => t.label),
      ["Overview", "Budget", "Transactions"],
      "expected Overview, Budget, and Transactions tabs"
    );
    assert.equal(initial.tabs[0].selected, "true");
    assert.equal(initial.tabs[0].tabIndex, 0);
    assert.equal(initial.tabs[1].selected, "false");
    assert.equal(initial.tabs[1].tabIndex, -1);
    assert.equal(initial.tabs[2].selected, "false");
    assert.equal(initial.tabs[2].tabIndex, -1);
    assert.deepEqual(
      initial.panels.map((p) => p.hidden),
      [false, true, true],
      "only Overview panel should be visible initially"
    );

    // Keyboard navigation: ArrowRight -> Budget, ArrowRight -> Transactions, Home -> Overview, End -> Transactions
    const overviewTab = session.page.locator('[role="tab"]', { hasText: "Overview" });
    await overviewTab.focus();
    await session.page.keyboard.press("ArrowRight");
    let state = await readTabsState();
    assert.equal(state.tabs[1].selected, "true", "ArrowRight activates Budget tab");
    assert.equal(state.tabs[1].focused, true, "ArrowRight moves focus to Budget tab");
    assert.deepEqual(state.panels.map((p) => p.hidden), [true, false, true]);

    await session.page.keyboard.press("ArrowRight");
    state = await readTabsState();
    assert.equal(state.tabs[2].selected, "true", "ArrowRight activates Transactions tab");
    assert.equal(state.tabs[2].focused, true);
    assert.deepEqual(state.panels.map((p) => p.hidden), [true, true, false]);

    await session.page.keyboard.press("Home");
    state = await readTabsState();
    assert.equal(state.tabs[0].selected, "true", "Home activates Overview tab");
    assert.equal(state.tabs[0].focused, true);

    await session.page.keyboard.press("End");
    state = await readTabsState();
    assert.equal(state.tabs[2].selected, "true", "End activates Transactions tab");
    assert.equal(state.tabs[2].focused, true);

    await session.page.keyboard.press("ArrowLeft");
    state = await readTabsState();
    assert.equal(state.tabs[1].selected, "true", "ArrowLeft activates Budget tab");
    assert.equal(state.tabs[1].focused, true);

    // Pointer click activates Overview
    await overviewTab.click();
    state = await readTabsState();
    assert.equal(state.tabs[0].selected, "true");
    assert.deepEqual(state.panels.map((p) => p.hidden), [false, true, true]);

    // Reset Demo button dispatches budgetapp:reset and updates polite status live region
    const resetObserved = await session.page.evaluate(() => {
      window.__resetCount = 0;
      document.addEventListener("budgetapp:reset", () => {
        window.__resetCount += 1;
      });
      document.querySelector("[data-reset-demo]").click();
      return {
        resetCount: window.__resetCount,
        statusText: document.querySelector("[data-demo-status]")?.textContent.trim() ?? "",
      };
    });
    assert.equal(resetObserved.resetCount, 1, "clicking Reset Demo dispatches budgetapp:reset");
    assert.ok(
      resetObserved.statusText.length > 0,
      "clicking Reset Demo announces confirmation in polite status live region"
    );
  } finally {
    await session.close();
  }
});

test("Project Demo shell meets WCAG AA contrast in both light and dark themes and has zero horizontal overflow on desktop and mobile", async () => {
  for (const viewport of ["desktopWide", "mobile"]) {
    const session = await harness.openPoster({
      viewport,
      reducedMotion: true,
      entry: "projects/budgetapp/",
    });

    try {
      const checkViewportAndContrast = async (themeLabel) => {
        const metrics = await session.page.evaluate(() => {
          const styleOf = (sel) => getComputedStyle(document.querySelector(sel));
          const controls = [
            ...document.querySelectorAll(".demo-topbar a, .demo-topbar button, [data-theme-toggle], [role='tab']"),
          ].map((el) => {
            const r = el.getBoundingClientRect();
            return {
              label: el.textContent.trim(),
              width: r.width,
              height: r.height,
            };
          });
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            controls,
            topbarBg: styleOf(".demo-topbar").backgroundColor,
            topbarLink: styleOf('.demo-topbar a[href="../../"]').color,
            topbarBadgeBg: styleOf(".demo-badge").backgroundColor,
            topbarBadgeText: styleOf(".demo-badge").color,
            workspaceBg: styleOf(".demo-workspace").backgroundColor,
            workspaceTitle: styleOf(".demo-title").color,
            workspaceSubtitle: styleOf(".demo-subtitle").color,
            panelBg: styleOf(".demo-panel").backgroundColor,
            panelHeading: styleOf(".demo-panel-heading").color,
            panelText: styleOf(".demo-panel-copy").color,
          };
        });

        assert.ok(
          metrics.scrollWidth <= metrics.innerWidth,
          `expected zero horizontal overflow at ${viewport} (${themeLabel}), got ${metrics.scrollWidth} > ${metrics.innerWidth}`
        );

        for (const control of metrics.controls) {
          assert.ok(
            control.height >= 44 && control.width >= 44,
            `expected control "${control.label}" to meet 44x44px touch target at ${viewport} (${themeLabel}), got ${control.width.toFixed(1)}x${control.height.toFixed(1)}`
          );
        }

        const pairs = [
          ["Top bar link on top bar canvas", metrics.topbarLink, metrics.topbarBg],
          ["Top bar demo badge text on badge surface", metrics.topbarBadgeText, metrics.topbarBadgeBg],
          ["Workspace title on workspace canvas", metrics.workspaceTitle, metrics.workspaceBg],
          ["Workspace subtitle on workspace canvas", metrics.workspaceSubtitle, metrics.workspaceBg],
          ["Panel heading on panel surface", metrics.panelHeading, metrics.panelBg],
          ["Panel copy on panel surface", metrics.panelText, metrics.panelBg],
        ];
        for (const [label, fg, bg] of pairs) {
          const ratio = contrastRatio(fg, bg);
          assert.ok(
            ratio >= 4.5,
            `expected ${label} (${fg} on ${bg}) in ${themeLabel} at ${viewport} to meet WCAG AA >= 4.5:1, got ${ratio.toFixed(2)}:1`
          );
        }
      };

      await checkViewportAndContrast("light");
      await session.page.locator("[data-theme-toggle]").click();
      await checkViewportAndContrast("dark");
    } finally {
      await session.close();
    }
  }
});
