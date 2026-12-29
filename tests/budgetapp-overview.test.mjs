import test from "node:test";
import assert from "node:assert/strict";

import { createPosterHarness, VIEWPORT_PRESETS } from "./helpers/poster-harness.mjs";

function parseRgb(cssColor) {
  const match = cssColor.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  assert.ok(match, `expected computed rgb()/rgba() color, got "${cssColor}"`);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  assert.equal(
    alpha,
    1,
    `expected opaque computed color for contrast calculation, got "${cssColor}"`
  );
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

let harness;

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

test("Overview tab displays four live KPI summaries in tabular numerals and syncs with month switching, budget edits, and Reset Demo", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const readOverviewKpis = () =>
      session.page.evaluate(() => {
        const panel = document.querySelector("#panel-overview");
        const monthButtons = [...panel.querySelectorAll("[data-overview-month-btn]")].map((btn) => ({
          month: btn.getAttribute("data-overview-month-btn"),
          label: btn.textContent.trim(),
          pressed: btn.getAttribute("aria-pressed"),
        }));

        const readKpi = (key) => {
          const el = panel.querySelector(`[data-overview-kpi="${key}"]`);
          const valueEl = el?.querySelector("[data-kpi-value]");
          return {
            label: el?.querySelector("[data-kpi-label]")?.textContent.trim() ?? "",
            value: valueEl?.textContent.trim() ?? "",
            fontVariantNumeric: valueEl ? getComputedStyle(valueEl).fontVariantNumeric : "",
          };
        };

        return {
          monthButtons,
          netBalance: readKpi("net-balance"),
          monthlyIncome: readKpi("monthly-income"),
          monthlySpent: readKpi("monthly-spent"),
          remainingToBudget: readKpi("remaining-to-budget"),
        };
      });

    // Initial active month is March 2025
    const mar = await readOverviewKpis();
    assert.deepEqual(
      mar.monthButtons.map((b) => b.month),
      ["2025-01", "2025-02", "2025-03"],
      "expected 3 consecutive month buttons in Overview"
    );
    assert.equal(mar.monthButtons[2].pressed, "true", "March 2025 is active by default");

    assert.equal(mar.netBalance.label, "Net Balance");
    assert.equal(mar.netBalance.value, "$16,738.00");
    assert.match(mar.netBalance.fontVariantNumeric, /tabular-nums/);

    assert.equal(mar.monthlyIncome.label, "Monthly Income");
    assert.equal(mar.monthlyIncome.value, "$5,300.00");
    assert.match(mar.monthlyIncome.fontVariantNumeric, /tabular-nums/);

    assert.equal(mar.monthlySpent.label, "Monthly Spent");
    assert.equal(mar.monthlySpent.value, "$2,752.00");
    assert.match(mar.monthlySpent.fontVariantNumeric, /tabular-nums/);

    assert.equal(mar.remainingToBudget.label, "Remaining to Budget");
    assert.equal(mar.remainingToBudget.value, "$2,300.00");
    assert.match(mar.remainingToBudget.fontVariantNumeric, /tabular-nums/);

    // Switch to February 2025 from Overview
    await session.page.locator('#panel-overview [data-overview-month-btn="2025-02"]').click();
    const feb = await readOverviewKpis();
    assert.equal(feb.monthButtons[1].pressed, "true");
    assert.equal(feb.monthlySpent.value, "$3,010.00");
    assert.equal(feb.monthlyIncome.value, "$5,300.00");
    assert.equal(feb.remainingToBudget.value, "$2,300.00");

    // Switching to Budget tab reflects the synced active month (February 2025)
    await session.page.locator("#tab-budget").click();
    const budgetFebPressed = await session.page
      .locator('#panel-budget [data-month-btn="2025-02"]')
      .getAttribute("aria-pressed");
    assert.equal(budgetFebPressed, "true", "Budget tab month switcher stays synced with Overview");

    // Edit February Dining Out limit from 240.00 -> 340.00 (+$100)
    const diningInput = session.page.locator('#panel-budget [data-limit-input="dining"]');
    await diningInput.fill("340");
    await diningInput.press("Enter");

    // Return to Overview: Remaining to Budget reflects the +$100 limit increase ($2,300 -> $2,200)
    await session.page.locator("#tab-overview").click();
    const febAfterEdit = await readOverviewKpis();
    assert.equal(febAfterEdit.remainingToBudget.value, "$2,200.00");

    // Reset Demo restores March 2025 and original seeded KPIs
    await session.page.locator("[data-reset-demo]").click();
    const afterReset = await readOverviewKpis();
    assert.equal(afterReset.monthButtons[2].pressed, "true");
    assert.equal(afterReset.monthlySpent.value, "$2,752.00");
    assert.equal(afterReset.remainingToBudget.value, "$2,300.00");
  } finally {
    await session.close();
  }
});

test("Overview tab renders a live visual spending-by-category breakdown using BudgetApp's sage/amber/terracotta palette and tabular numerals", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const readBreakdown = () =>
      session.page.evaluate(() => {
        const section = document.querySelector("#panel-overview [data-overview-breakdown]");
        if (!section) {
          return null;
        }
        const rows = [...section.querySelectorAll("[data-breakdown-category]")].map((row) => {
          const amountEl = row.querySelector("[data-breakdown-amount]");
          const shareEl = row.querySelector("[data-breakdown-share]");
          const barEl = row.querySelector("[data-breakdown-bar]");
          const badgeEl = row.querySelector("[data-breakdown-status]");
          return {
            id: row.getAttribute("data-breakdown-category"),
            name: row.querySelector("[data-breakdown-name]")?.textContent.trim() ?? "",
            amount: amountEl?.textContent.trim() ?? "",
            share: shareEl?.textContent.trim() ?? "",
            status: row.getAttribute("data-status") ?? "",
            badgeText: badgeEl?.textContent.trim() ?? "",
            barWidth: barEl ? barEl.getBoundingClientRect().width : 0,
            barColor: barEl ? getComputedStyle(barEl).backgroundColor : "",
            amountTabular: amountEl ? getComputedStyle(amountEl).fontVariantNumeric : "",
            shareTabular: shareEl ? getComputedStyle(shareEl).fontVariantNumeric : "",
          };
        });
        const statusSummary = [...section.querySelectorAll("[data-breakdown-segment]")].map((seg) => ({
          status: seg.getAttribute("data-breakdown-segment"),
          width: seg.getBoundingClientRect().width,
        }));
        return { rows, statusSummary };
      });

    const mar = await readBreakdown();
    assert.ok(mar, "expected spending-by-category breakdown section in Overview");
    assert.equal(mar.rows.length, 7, "expected all 7 spending categories in March breakdown");

    // Sorted descending by spending: Rent & Utilities ($1,640) -> Groceries ($485) -> Dining Out ($245) ...
    assert.deepEqual(
      mar.rows.map((r) => r.id),
      ["rent", "groceries", "dining", "home", "transit", "health", "entertainment"]
    );
    assert.equal(mar.rows[0].amount, "$1,640.00");
    assert.equal(mar.rows[0].share, "59.6%");
    assert.equal(mar.rows[1].amount, "$485.00");
    assert.equal(mar.rows[1].share, "17.6%");
    assert.equal(mar.rows[2].amount, "$245.00");
    assert.equal(mar.rows[2].status, "terracotta");

    // All three semantic palette statuses (sage, amber, terracotta) are present with distinct bar colors
    const statusesPresent = new Set(mar.rows.map((r) => r.status));
    assert.deepEqual(statusesPresent, new Set(["sage", "amber", "terracotta"]));
    const barColorByStatus = new Map(mar.rows.map((r) => [r.status, r.barColor]));
    assert.equal(
      new Set(barColorByStatus.values()).size,
      3,
      "sage, amber, and terracotta bars must render distinct semantic palette colors"
    );

    // Visual bars are proportional (highest-spend category has wider bar than lower-spend categories)
    assert.ok(
      mar.rows[0].barWidth > mar.rows[1].barWidth && mar.rows[1].barWidth > mar.rows[2].barWidth,
      "expected visual spending bars to scale proportionally with category spending"
    );

    // Tabular numerals applied to amounts and percentages
    for (const row of mar.rows) {
      assert.match(row.amountTabular, /tabular-nums/);
      assert.match(row.shareTabular, /tabular-nums/);
    }

    // Switching to February 2025 updates breakdown amounts live
    await session.page.locator('#panel-overview [data-overview-month-btn="2025-02"]').click();
    const feb = await readBreakdown();
    const febGroceries = feb.rows.find((r) => r.id === "groceries");
    assert.equal(febGroceries.amount, "$580.00");

    // Editing January Dining Out limit in Budget tab flips March Dining Out in Overview from terracotta -> amber
    await session.page.locator("#tab-budget").click();
    await session.page.locator('#panel-budget [data-month-btn="2025-01"]').click();
    const diningInput = session.page.locator('#panel-budget [data-limit-input="dining"]');
    await diningInput.fill("300");
    await diningInput.press("Enter");

    await session.page.locator("#tab-overview").click();
    await session.page.locator('#panel-overview [data-overview-month-btn="2025-03"]').click();
    const marAfterEdit = await readBreakdown();
    const diningAfterEdit = marAfterEdit.rows.find((r) => r.id === "dining");
    assert.equal(
      diningAfterEdit.status,
      "amber",
      "expected March Dining Out breakdown status to update live to amber after January limit increase"
    );

    // Reset Demo restores original March Dining Out terracotta status
    await session.page.locator("[data-reset-demo]").click();
    const marAfterReset = await readBreakdown();
    const diningAfterReset = marAfterReset.rows.find((r) => r.id === "dining");
    assert.equal(diningAfterReset.status, "terracotta");
  } finally {
    await session.close();
  }
});

test("every text/surface pair across the BudgetApp Project Demo top bar and workspace meets WCAG AA (>= 4.5:1) in light and dark themes while Poster stays light", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const auditThemeContrast = async (themeLabel) => {
      // Audit Overview tab + top bar + workspace shell
      await session.page.locator("#tab-overview").click();
      const overviewPairs = await session.page.evaluate(() => {
        const s = (selector) => {
          const el = document.querySelector(selector);
          if (!el) {
            throw new Error(`Missing element for contrast audit: ${selector}`);
          }
          return getComputedStyle(el);
        };

        const topbarBg = s(".demo-topbar").backgroundColor;
        const badgeBg = s(".demo-badge").backgroundColor;
        const resetBg = s("[data-reset-demo]").backgroundColor;
        const workspaceBg = s(".demo-workspace").backgroundColor;
        const toggleBg = s("[data-theme-toggle]").backgroundColor;
        const tabStripBg = s(".demo-tabs").backgroundColor;
        const activeTabBg = s('.demo-tab[aria-selected="true"]').backgroundColor;
        const panelBg = s("#panel-overview").backgroundColor;
        const monthStripBg = s("#panel-overview [data-overview-month-switcher]").backgroundColor;
        const activeMonthBg = s('#panel-overview [data-overview-month-btn][aria-pressed="true"]').backgroundColor;
        const kpiCardBg = s(".overview-kpi-card").backgroundColor;
        const breakdownBg = s(".overview-breakdown").backgroundColor;

        const pairs = [
          ["Top bar Back link on top bar", s(".demo-back-link").color, topbarBg],
          ["Top bar badge on badge surface", s(".demo-badge").color, badgeBg],
          ["Top bar Reset Demo button on button surface", s("[data-reset-demo]").color, resetBg],
          ["Top bar GitHub link on top bar", s('.demo-topbar a[target="_blank"]').color, topbarBg],
          ["Workspace title on canvas", s(".demo-title").color, workspaceBg],
          ["Workspace subtitle on canvas", s(".demo-subtitle").color, workspaceBg],
          ["Theme toggle text on toggle surface", s("[data-theme-toggle]").color, toggleBg],
          ["Active tab text on active tab", s('.demo-tab[aria-selected="true"]').color, activeTabBg],
          ["Inactive tab text on tab strip", s('.demo-tab[aria-selected="false"]').color, tabStripBg],
          ["Overview heading on panel", s("#panel-overview .demo-panel-heading").color, panelBg],
          ["Overview copy on panel", s("#panel-overview .demo-panel-copy").color, panelBg],
          ["Active month button on active surface", s('#panel-overview [data-overview-month-btn][aria-pressed="true"]').color, activeMonthBg],
          ["Inactive month button on month strip", s('#panel-overview [data-overview-month-btn][aria-pressed="false"]').color, monthStripBg],
          ["KPI label on KPI card", s('[data-overview-kpi="monthly-spent"] [data-kpi-label]').color, kpiCardBg],
          ["KPI neutral value on KPI card", s('[data-overview-kpi="monthly-spent"] [data-kpi-value]').color, kpiCardBg],
          ["KPI positive value on KPI card", s('[data-overview-kpi="net-balance"] [data-kpi-value]').color, kpiCardBg],
          ["KPI meta on KPI card", s('[data-overview-kpi="net-balance"] .overview-kpi-meta').color, kpiCardBg],
          ["Breakdown heading on breakdown card", s(".overview-breakdown-heading").color, breakdownBg],
          ["Breakdown legend text on breakdown card", s(".overview-breakdown-legend").color, breakdownBg],
          ["Breakdown category name on breakdown card", s("[data-breakdown-name]").color, breakdownBg],
          ["Breakdown amount on breakdown card", s("[data-breakdown-amount]").color, breakdownBg],
          ["Breakdown share on breakdown card", s("[data-breakdown-share]").color, breakdownBg],
        ];

        for (const status of ["sage", "amber", "terracotta"]) {
          const badge = document.querySelector(`#panel-overview .budget-status-${status}`);
          if (badge) {
            const bs = getComputedStyle(badge);
            pairs.push([`Overview ${status} status badge`, bs.color, bs.backgroundColor]);
          }
        }

        return pairs;
      });

      // Audit Budget tab specific surfaces (inputs, negative/warning/positive values)
      await session.page.locator("#tab-budget").click();
      const budgetPairs = await session.page.evaluate(() => {
        const s = (selector) => getComputedStyle(document.querySelector(selector));
        const panelBg = s("#panel-budget").backgroundColor;
        const inputBg = s("#panel-budget .budget-limit-field").backgroundColor;
        return [
          ["Budget limit input on input canvas", s("#panel-budget .budget-limit-input").color, inputBg],
          ["Budget positive value on panel", s("#panel-budget .budget-val-positive").color, panelBg],
          ["Budget warning value on panel", s("#panel-budget .budget-val-warning").color, panelBg],
          ["Budget negative value on panel", s("#panel-budget .budget-val-negative").color, panelBg],
        ];
      });

      for (const [label, fg, bg] of [...overviewPairs, ...budgetPairs]) {
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `expected ${label} (${fg} on ${bg}) in ${themeLabel} theme to meet WCAG AA >= 4.5:1, got ${ratio.toFixed(2)}:1`
        );
      }
    };

    await auditThemeContrast("light");
    await session.page.locator("[data-theme-toggle]").click();
    await auditThemeContrast("dark");
  } finally {
    await session.close();
  }

  // Confirm Poster remains locked to its light palette even under OS dark color-scheme
  const darkPosterSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    colorScheme: "dark",
    entry: "index.html",
  });
  try {
    const posterState = await darkPosterSession.page.evaluate(() => ({
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      posterBg: getComputedStyle(document.querySelector(".poster")).backgroundColor,
    }));
    assert.equal(posterState.colorScheme, "light");
    assert.equal(posterState.posterBg, "rgb(245, 241, 232)");
  } finally {
    await darkPosterSession.close();
  }
});

test("Project Demo suppresses animations and transitions under prefers-reduced-motion: reduce while preserving color and state feedback", async () => {
  const defaultSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: false,
    entry: "projects/budgetapp/",
  });

  try {
    const defaultDurations = await defaultSession.page.evaluate(() => {
      const selectors = [
        ".demo-workspace",
        ".demo-theme-toggle",
        ".demo-tab",
        ".overview-breakdown-fill",
      ];
      return selectors.map((selector) => ({
        selector,
        transitionDuration: getComputedStyle(document.querySelector(selector)).transitionDuration,
      }));
    });
    for (const { selector, transitionDuration } of defaultDurations) {
      assert.notEqual(
        transitionDuration,
        "0s",
        `expected ${selector} to have active transitions when reduced motion is off`
      );
    }
  } finally {
    await defaultSession.close();
  }

  const reducedSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const reducedTransitions = await reducedSession.page.evaluate(() => {
      const selectors = [
        ".demo-topbar-link",
        ".demo-topbar-btn",
        ".demo-workspace",
        ".demo-theme-toggle",
        ".demo-tab",
        "#panel-overview [data-overview-month-btn]",
        ".overview-segmented-slice",
        ".overview-breakdown-fill",
      ];
      return selectors.map((selector) => {
        const style = getComputedStyle(document.querySelector(selector));
        return {
          selector,
          animationName: style.animationName,
          transitionProperty: style.transitionProperty,
          transitionDuration: style.transitionDuration,
        };
      });
    });

    for (const item of reducedTransitions) {
      assert.equal(
        item.animationName,
        "none",
        `expected ${item.selector} animation suppressed under prefers-reduced-motion: reduce`
      );
      assert.ok(
        item.transitionProperty === "none" || item.transitionDuration === "0s",
        `expected ${item.selector} transitions suppressed under prefers-reduced-motion: reduce, got ${item.transitionProperty} (${item.transitionDuration})`
      );
    }

    // Color and state feedback remain active under reduced motion
    const beforeBg = await reducedSession.page.evaluate(
      () => getComputedStyle(document.querySelector(".demo-workspace")).backgroundColor
    );
    await reducedSession.page.locator("[data-theme-toggle]").click();
    const afterBg = await reducedSession.page.evaluate(
      () => getComputedStyle(document.querySelector(".demo-workspace")).backgroundColor
    );
    assert.notEqual(afterBg, beforeBg, "theme toggle color feedback remains active under reduced motion");

    await reducedSession.page.locator('#panel-overview [data-overview-month-btn="2025-01"]').click();
    const janSpent = await reducedSession.page
      .locator('[data-overview-kpi="monthly-spent"] [data-kpi-value]')
      .textContent();
    assert.equal(janSpent?.trim(), "$2,810.00", "month state feedback remains active under reduced motion");
  } finally {
    await reducedSession.close();
  }
});

test("Project Demo interactive controls meet accessible labeling, keyboard operability, touch-target sizing, and zero horizontal overflow across all viewport presets", async () => {
  // Keyboard operability for Overview month switcher and theme toggle
  const kbSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });
  try {
    const janBtn = kbSession.page.locator('#panel-overview [data-overview-month-btn="2025-01"]');
    await janBtn.focus();
    await kbSession.page.keyboard.press("Enter");
    const spentText = await kbSession.page
      .locator('[data-overview-kpi="monthly-spent"] [data-kpi-value]')
      .textContent();
    assert.equal(spentText?.trim(), "$2,810.00", "Enter key on focused Overview month button updates KPIs");

    const themeBtn = kbSession.page.locator("[data-theme-toggle]");
    await themeBtn.focus();
    await kbSession.page.keyboard.press("Space");
    const themeAttr = await kbSession.page.locator(".demo-workspace").getAttribute("data-theme");
    assert.equal(themeAttr, "dark", "Space key on focused theme toggle switches demo theme");
  } finally {
    await kbSession.close();
  }

  // Responsive zero-overflow, accessible labeling, and >= 44x44px touch targets across all 5 presets
  for (const [presetName, viewport] of Object.entries(VIEWPORT_PRESETS)) {
    const session = await harness.openPoster({
      viewport: presetName,
      reducedMotion: true,
      entry: "projects/budgetapp/",
    });

    try {
      const checkView = async (tabId, themeLabel) => {
        await session.page.locator(tabId).click();
        const report = await session.page.evaluate(() => {
          const visibleControls = [
            ...document.querySelectorAll("a, button, input, select, textarea"),
          ].filter((el) => {
            if (el.closest("[hidden]")) {
              return false;
            }
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });

          const controls = visibleControls.map((el) => {
            const rect = el.getBoundingClientRect();
            const ariaLabel = el.getAttribute("aria-label")?.trim() ?? "";
            const text = el.textContent?.trim() ?? "";
            const id = el.getAttribute("id");
            const explicitLabel = id
              ? document.querySelector(`label[for="${id}"]`)?.textContent?.trim() ?? ""
              : "";
            const wrappingLabel = el.closest("label")?.textContent?.trim() ?? "";
            const accessibleName = ariaLabel || explicitLabel || wrappingLabel || text;

            return {
              tag: el.tagName.toLowerCase(),
              accessibleName,
              width: rect.width,
              height: rect.height,
            };
          });

          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            controls,
          };
        });

        assert.ok(
          report.scrollWidth <= report.innerWidth,
          `expected zero horizontal overflow on ${tabId} at ${presetName} (${viewport.width}x${viewport.height}, ${themeLabel}), got scrollWidth=${report.scrollWidth} > innerWidth=${report.innerWidth}`
        );

        assert.ok(report.controls.length > 0, `expected interactive controls on ${tabId}`);
        for (const control of report.controls) {
          assert.ok(
            control.accessibleName.length > 0,
            `expected accessible name for <${control.tag}> on ${tabId} at ${presetName}`
          );
          assert.ok(
            control.width >= 44 && control.height >= 44,
            `expected "${control.accessibleName}" (<${control.tag}>) on ${tabId} at ${presetName} (${themeLabel}) to meet 44x44px touch target, got ${control.width.toFixed(1)}x${control.height.toFixed(1)}`
          );
        }
      };

      await checkView("#tab-overview", "light");
      await checkView("#tab-budget", "light");
      await session.page.locator("[data-theme-toggle]").click();
      await checkView("#tab-overview", "dark");
      await checkView("#tab-budget", "dark");
    } finally {
      await session.close();
    }
  }
});
