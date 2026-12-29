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

test("Budget tab displays 3-month switcher, grouped categories, rollovers, and sage/amber/terracotta progress bars", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.locator("#tab-budget").click();

    const initial = await session.page.evaluate(() => {
      const monthButtons = [...document.querySelectorAll("[data-month-btn]")].map((btn) => ({
        month: btn.getAttribute("data-month-btn"),
        label: btn.textContent.trim(),
        pressed: btn.getAttribute("aria-pressed"),
      }));

      const groups = [...document.querySelectorAll("[data-budget-group]")].map((group) =>
        group.getAttribute("data-budget-group")
      );

      const readRow = (id) => {
        const row = document.querySelector(`[data-category-row="${id}"]`);
        return {
          limit: row?.querySelector(`[data-limit-input="${id}"]`)?.value ?? "",
          rollover: row?.querySelector("[data-category-rollover]")?.textContent.trim() ?? "",
          spent: row?.querySelector("[data-category-spent]")?.textContent.trim() ?? "",
          remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim() ?? "",
          status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status") ?? "",
          tabularRemaining: getComputedStyle(
            row.querySelector("[data-category-remaining]")
          ).fontVariantNumeric,
        };
      };

      return {
        monthButtons,
        groups,
        groceries: readRow("groceries"),
        dining: readRow("dining"),
        transit: readRow("transit"),
      };
    });

    assert.deepEqual(
      initial.monthButtons.map((b) => b.month),
      ["2025-01", "2025-02", "2025-03"],
      "expected 3 consecutive month buttons"
    );
    assert.equal(initial.monthButtons[2].pressed, "true", "March 2025 is active by default");
    assert.deepEqual(initial.groups, ["essentials", "lifestyle", "flex"]);

    // March 2025 showcases all three statuses and visible rollover carryovers
    assert.equal(initial.groceries.rollover, "+$30.00");
    assert.equal(initial.groceries.spent, "$485.00");
    assert.equal(initial.groceries.remaining, "$95.00");
    assert.equal(initial.groceries.status, "amber");
    assert.match(initial.groceries.tabularRemaining, /tabular-nums/);

    assert.equal(initial.dining.rollover, "-$35.00");
    assert.equal(initial.dining.spent, "$245.00");
    assert.equal(initial.dining.remaining, "-$40.00");
    assert.equal(initial.dining.status, "terracotta");

    assert.equal(initial.transit.rollover, "+$35.00");
    assert.equal(initial.transit.status, "sage");

    // Switching to January 2025 shows $0.00 rollovers and January spent amounts
    await session.page.locator('[data-month-btn="2025-01"]').click();
    const janGroceries = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="groceries"]');
      return {
        rollover: row?.querySelector("[data-category-rollover]")?.textContent.trim(),
        spent: row?.querySelector("[data-category-spent]")?.textContent.trim(),
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
      };
    });
    assert.equal(janGroceries.rollover, "$0.00");
    assert.equal(janGroceries.spent, "$490.00");
    assert.equal(janGroceries.remaining, "$60.00");

    // Switching to February 2025 shows January's +$60.00 carried into Groceries
    await session.page.locator('[data-month-btn="2025-02"]').click();
    const febGroceriesRollover = await session.page
      .locator('[data-category-row="groceries"] [data-category-rollover]')
      .textContent();
    assert.equal(febGroceriesRollover?.trim(), "+$60.00");
  } finally {
    await session.close();
  }
});

test("editing a category monthly limit inline recalculates remaining, status, totals, downstream rollovers, persists across reload, and resets cleanly", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.locator("#tab-budget").click();
    await session.page.locator('[data-month-btn="2025-01"]').click();

    const readTotals = () =>
      session.page.evaluate(() => ({
        monthLimit: document.querySelector("[data-summary-limit]")?.textContent.trim(),
        monthRemaining: document.querySelector("[data-summary-remaining]")?.textContent.trim(),
        lifestyleLimit: document
          .querySelector('[data-budget-group="lifestyle"] [data-group-limit]')
          ?.textContent.trim(),
        lifestyleRemaining: document
          .querySelector('[data-budget-group="lifestyle"] [data-group-remaining]')
          ?.textContent.trim(),
      }));

    const beforeJan = await readTotals();
    assert.equal(beforeJan.lifestyleLimit, "$360.00");

    // Edit January Dining Out limit from 240.00 -> 300.00
    const diningInput = session.page.locator('[data-limit-input="dining"]');
    await diningInput.fill("300");
    await diningInput.press("Enter");

    const afterJan = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="dining"]');
      return {
        limitValue: row?.querySelector('[data-limit-input="dining"]')?.value,
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
        status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status"),
        lifestyleLimit: document
          .querySelector('[data-budget-group="lifestyle"] [data-group-limit]')
          ?.textContent.trim(),
        monthLimit: document.querySelector("[data-summary-limit]")?.textContent.trim(),
      };
    });

    assert.equal(afterJan.limitValue, "300.00");
    assert.equal(afterJan.remaining, "$35.00");
    assert.equal(afterJan.status, "amber");
    assert.equal(afterJan.lifestyleLimit, "$420.00");
    assert.notEqual(afterJan.monthLimit, beforeJan.monthLimit);

    // Downstream March Dining Out rollover updates from -$35.00 to +$25.00 and flips terracotta -> amber
    await session.page.locator('[data-month-btn="2025-03"]').click();
    const afterMar = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="dining"]');
      return {
        rollover: row?.querySelector("[data-category-rollover]")?.textContent.trim(),
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
        status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status"),
      };
    });
    assert.equal(afterMar.rollover, "+$25.00");
    assert.equal(afterMar.remaining, "$20.00");
    assert.equal(afterMar.status, "amber");

    // Reloading persists the edited January limit and downstream March rollover
    await session.page.reload({ waitUntil: "load" });
    await session.page.locator("#tab-budget").click();

    const afterReloadMar = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="dining"]');
      return {
        rollover: row?.querySelector("[data-category-rollover]")?.textContent.trim(),
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
        status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status"),
      };
    });
    assert.equal(afterReloadMar.rollover, "+$25.00");
    assert.equal(afterReloadMar.remaining, "$20.00");
    assert.equal(afterReloadMar.status, "amber");

    // Clicking Reset Demo immediately restores original seeded dataset
    await session.page.locator("[data-reset-demo]").click();
    const afterResetMar = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="dining"]');
      return {
        rollover: row?.querySelector("[data-category-rollover]")?.textContent.trim(),
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
        status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status"),
      };
    });
    assert.equal(afterResetMar.rollover, "-$35.00");
    assert.equal(afterResetMar.remaining, "-$40.00");
    assert.equal(afterResetMar.status, "terracotta");
  } finally {
    await session.close();
  }
});

test("Budget tab meets WCAG AA contrast in light and dark themes with zero horizontal overflow on desktop and mobile", async () => {
  for (const viewport of ["desktopWide", "mobile"]) {
    const session = await harness.openPoster({
      viewport,
      reducedMotion: true,
      entry: "projects/budgetapp/",
    });

    try {
      await session.page.locator("#tab-budget").click();

      const verifyTheme = async (themeLabel) => {
        const metrics = await session.page.evaluate(() => {
          const panel = document.querySelector("#panel-budget");
          const panelBg = getComputedStyle(panel).backgroundColor;
          const summaryCard = document.querySelector(".budget-summary-card");
          const summaryBg = getComputedStyle(summaryCard).backgroundColor;
          const summaryLabel = getComputedStyle(
            summaryCard.querySelector(".budget-summary-label")
          ).color;
          const summaryValue = getComputedStyle(
            summaryCard.querySelector(".budget-summary-value")
          ).color;

          const statusBadges = ["sage", "amber", "terracotta"].map((status) => {
            const el = document.querySelector(`[data-status-badge="${status}"]`);
            return {
              status,
              color: getComputedStyle(el).color,
              bg: getComputedStyle(el).backgroundColor,
            };
          });

          const controls = [
            ...document.querySelectorAll("#panel-budget [data-month-btn], #panel-budget [data-limit-input]"),
          ].map((el) => {
            const r = el.getBoundingClientRect();
            return {
              label: el.getAttribute("aria-label") || el.textContent.trim(),
              width: r.width,
              height: r.height,
            };
          });

          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            panelBg,
            summaryBg,
            summaryLabel,
            summaryValue,
            statusBadges,
            controls,
          };
        });

        assert.ok(
          metrics.scrollWidth <= metrics.innerWidth,
          `expected zero horizontal overflow in Budget tab at ${viewport} (${themeLabel}), got ${metrics.scrollWidth} > ${metrics.innerWidth}`
        );

        for (const control of metrics.controls) {
          assert.ok(
            control.height >= 44 && control.width >= 44,
            `expected Budget control "${control.label}" to meet 44x44px touch target at ${viewport} (${themeLabel}), got ${control.width.toFixed(1)}x${control.height.toFixed(1)}`
          );
        }

        const pairs = [
          ["Summary label on summary card", metrics.summaryLabel, metrics.summaryBg],
          ["Summary value on summary card", metrics.summaryValue, metrics.summaryBg],
          ...metrics.statusBadges.map((b) => [
            `Status badge (${b.status})`,
            b.color,
            b.bg,
          ]),
        ];
        for (const [label, fg, bg] of pairs) {
          const ratio = contrastRatio(fg, bg);
          assert.ok(
            ratio >= 4.5,
            `expected ${label} (${fg} on ${bg}) in ${themeLabel} at ${viewport} to meet WCAG AA >= 4.5:1, got ${ratio.toFixed(2)}:1`
          );
        }
      };

      await verifyTheme("light");
      await session.page.locator("[data-theme-toggle]").click();
      await verifyTheme("dark");
    } finally {
      await session.close();
    }
  }
});
