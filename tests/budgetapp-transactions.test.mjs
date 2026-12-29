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

test("Transactions tab displays live account balances alongside a searchable, filterable ledger with empty state", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.locator("#tab-transactions").click();

    const initial = await session.page.evaluate(() => {
      const balances = [...document.querySelectorAll("[data-account-balance]")].map((el) => ({
        id: el.getAttribute("data-account-balance"),
        text: el.textContent.trim(),
        tabular: getComputedStyle(el).fontVariantNumeric,
      }));
      const rows = [...document.querySelectorAll("[data-tx-row]")];
      return {
        balances,
        rowCount: rows.length,
        firstPayee: rows[0]?.querySelector("[data-tx-payee]")?.textContent.trim() ?? "",
      };
    });

    assert.equal(initial.balances.length, 3, "expected 3 live account balances");
    assert.deepEqual(
      initial.balances.map((b) => b.id),
      ["checking", "savings", "credit"]
    );
    for (const bal of initial.balances) {
      assert.match(bal.tabular, /tabular-nums/);
      assert.match(bal.text, /^-?\$[\d,]+\.\d{2}$/);
    }
    assert.equal(initial.rowCount, 36, "expected all 36 seeded transactions initially");

    // Search by payee
    const searchInput = session.page.locator("[data-tx-search]");
    await searchInput.fill("Trader Joe");
    assert.equal(await session.page.locator("[data-tx-row]").count(), 3);

    // Search by notes
    await searchInput.fill("Valentine");
    assert.equal(await session.page.locator("[data-tx-row]").count(), 1);
    assert.match(
      (await session.page.locator("[data-tx-row] [data-tx-payee]").first().textContent()) ?? "",
      /Osteria Luna/
    );

    // Empty state when no entries match
    await searchInput.fill("nonexistent-payee-xyz");
    assert.equal(await session.page.locator("[data-tx-row]").count(), 0);
    assert.equal(await session.page.locator("[data-tx-empty]").isVisible(), true);

    // Clear filters restores ledger
    await session.page.locator("[data-tx-clear-filters]").click();
    assert.equal(await session.page.locator("[data-tx-row]").count(), 36);

    // Filter by account (savings shows transfers into savings)
    await session.page.locator("[data-tx-filter-account]").selectOption("savings");
    assert.equal(await session.page.locator("[data-tx-row]").count(), 2);

    // Filter by month + category
    await session.page.locator("[data-tx-filter-account]").selectOption("");
    await session.page.locator("[data-tx-filter-month]").selectOption("2025-02");
    await session.page.locator("[data-tx-filter-category]").selectOption("dining");
    assert.equal(await session.page.locator("[data-tx-row]").count(), 2);
  } finally {
    await session.close();
  }
});

test("inline category reassignment and transaction deletion immediately update account balances, Budget totals, downstream rollovers, and persist across reload", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.locator("#tab-transactions").click();

    const readCreditBalance = async () =>
      (await session.page.locator('[data-account-balance="credit"]').textContent())?.trim();

    const initialCredit = await readCreditBalance();

    // Filter to January to locate tx-2025-01-04 (Bistro Verde, $145.00 in Dining Out on credit)
    await session.page.locator("[data-tx-filter-month]").selectOption("2025-01");
    const catSelect = session.page.locator('[data-tx-category-select="tx-2025-01-04"]');
    assert.equal(await catSelect.inputValue(), "dining");

    // Reassign from dining -> home
    await catSelect.selectOption("home");
    assert.equal(await readCreditBalance(), initialCredit, "category change keeps account balance unchanged");

    // Switch to Budget tab (March 2025 active) -> Dining Out rollover improves from -$35.00 to +$110.00 (+$145)
    await session.page.locator("#tab-budget").click();
    const afterReassignMar = await session.page.evaluate(() => {
      const diningRow = document.querySelector('[data-category-row="dining"]');
      const homeRow = document.querySelector('[data-category-row="home"]');
      return {
        diningRollover: diningRow?.querySelector("[data-category-rollover]")?.textContent.trim(),
        diningRemaining: diningRow?.querySelector("[data-category-remaining]")?.textContent.trim(),
        homeRollover: homeRow?.querySelector("[data-category-rollover]")?.textContent.trim(),
      };
    });
    assert.equal(afterReassignMar.diningRollover, "+$110.00");
    assert.equal(afterReassignMar.diningRemaining, "$105.00");
    assert.equal(afterReassignMar.homeRollover, "-$130.00");

    // Switch back to Transactions and delete tx-2025-01-04 ($145.00 on credit)
    await session.page.locator("#tab-transactions").click();
    await session.page.locator('[data-tx-delete="tx-2025-01-04"]').click();
    assert.equal(await session.page.locator('[data-tx-row="tx-2025-01-04"]').count(), 0);

    const creditAfterDelete = await readCreditBalance();
    assert.notEqual(creditAfterDelete, initialCredit, "deleting expense updates account balance");

    // Check Budget tab: March Home rollover restored to +$15.00
    await session.page.locator("#tab-budget").click();
    const marHomeRollover = (
      await session.page
        .locator('[data-category-row="home"] [data-category-rollover]')
        .textContent()
    )?.trim();
    assert.equal(marHomeRollover, "+$15.00");

    // Reload persists both changes
    await session.page.reload({ waitUntil: "load" });
    await session.page.locator("#tab-transactions").click();
    assert.equal(await session.page.locator('[data-tx-row="tx-2025-01-04"]').count(), 0);
    assert.equal(await readCreditBalance(), creditAfterDelete);

    // Reset Demo restores the deleted transaction and original balance
    await session.page.locator("[data-reset-demo]").click();
    assert.equal(await session.page.locator('[data-tx-row="tx-2025-01-04"]').count(), 1);
    assert.equal(await readCreditBalance(), initialCredit);
  } finally {
    await session.close();
  }
});

test("Quick-Add dialog opens via button and n shortcut, ignores n inside form fields/open overlays, and dismisses via Escape and close button", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const dialog = session.page.locator("[data-quick-add-dialog]");
    assert.equal(await dialog.isVisible(), false, "Quick-Add dialog starts closed");

    // Open via global header Quick-Add button
    const headerQuickAddBtn = session.page.locator(".demo-workspace-header [data-open-quick-add]");
    await headerQuickAddBtn.click();
    assert.equal(await dialog.isVisible(), true, "clicking Quick-Add button opens dialog");
    assert.equal(await dialog.getAttribute("role"), "dialog");
    assert.equal(await dialog.getAttribute("aria-modal"), "true");

    // Dismiss via close button
    await session.page.locator("[data-quick-add-close]").first().click();
    assert.equal(await dialog.isVisible(), false, "close button dismisses Quick-Add dialog");

    // Open via 'n' keyboard shortcut from neutral focus
    await session.page.locator("#tab-transactions").click();
    await session.page.keyboard.press("n");
    assert.equal(await dialog.isVisible(), true, "pressing n opens Quick-Add dialog");

    // Dismiss via Escape
    await session.page.keyboard.press("Escape");
    assert.equal(await dialog.isVisible(), false, "pressing Escape dismisses Quick-Add dialog");

    // Typing 'n' inside search input must NOT open the dialog
    const searchInput = session.page.locator("[data-tx-search]");
    await searchInput.focus();
    await session.page.keyboard.type("northwind");
    assert.equal(await dialog.isVisible(), false, "n inside input does not open Quick-Add");
    assert.equal(await searchInput.inputValue(), "northwind");

    // Pressing 'n' while focused on a <select> must NOT open the dialog
    const monthSelect = session.page.locator("[data-tx-filter-month]");
    await monthSelect.focus();
    await session.page.keyboard.press("n");
    assert.equal(await dialog.isVisible(), false, "n inside select does not open Quick-Add");
  } finally {
    await session.close();
  }
});

test("Quick-Add submits expense, income, and transfer, immediately updating balances, ledger, Budget tab, and persisting across reload", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    await session.page.locator("#tab-transactions").click();

    const readBalances = () =>
      session.page.evaluate(() => ({
        checking: document.querySelector('[data-account-balance="checking"]')?.textContent.trim(),
        savings: document.querySelector('[data-account-balance="savings"]')?.textContent.trim(),
        credit: document.querySelector('[data-account-balance="credit"]')?.textContent.trim(),
      }));

    const before = await readBalances();

    // 1. Add Expense via 'n' shortcut ($100.00 in March groceries on credit -> flips groceries from $95.00 amber to -$5.00 terracotta)
    await session.page.keyboard.press("n");
    await session.page.locator('[data-qa-type="expense"]').click();
    await session.page.locator("[data-qa-date]").fill("2025-03-28");
    await session.page.locator("[data-qa-payee]").fill("Fresh Market Co-op");
    await session.page.locator("[data-qa-amount]").fill("100.00");
    await session.page.locator("[data-qa-account]").selectOption("credit");
    await session.page.locator("[data-qa-category]").selectOption("groceries");
    await session.page.locator("[data-qa-notes]").fill("Weekly produce restock");
    await session.page.locator("[data-qa-submit]").click();

    assert.equal(await session.page.locator("[data-quick-add-dialog]").isVisible(), false);
    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "Fresh Market Co-op" }).count(),
      1
    );

    // Check Budget tab immediately reflects the new expense
    await session.page.locator("#tab-budget").click();
    const marGroceries = await session.page.evaluate(() => {
      const row = document.querySelector('[data-category-row="groceries"]');
      return {
        spent: row?.querySelector("[data-category-spent]")?.textContent.trim(),
        remaining: row?.querySelector("[data-category-remaining]")?.textContent.trim(),
        status: row?.querySelector("[data-category-progress]")?.getAttribute("data-status"),
      };
    });
    assert.equal(marGroceries.spent, "$585.00");
    assert.equal(marGroceries.remaining, "-$5.00");
    assert.equal(marGroceries.status, "terracotta");

    // 2. Add Income via button ($500.00 into checking)
    await session.page.locator("#tab-transactions").click();
    await session.page.locator("#panel-transactions [data-open-quick-add]").click();
    await session.page.locator('[data-qa-type="income"]').click();
    await session.page.locator("[data-qa-date]").fill("2025-03-29");
    await session.page.locator("[data-qa-payee]").fill("Design Consulting");
    await session.page.locator("[data-qa-amount]").fill("500");
    await session.page.locator("[data-qa-account]").selectOption("checking");
    await session.page.locator("[data-qa-submit]").click();

    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "Design Consulting" }).count(),
      1
    );

    // 3. Add Transfer via button ($300.00 checking -> savings)
    await session.page.locator("#panel-transactions [data-open-quick-add]").click();
    await session.page.locator('[data-qa-type="transfer"]').click();
    await session.page.locator("[data-qa-date]").fill("2025-03-30");
    await session.page.locator("[data-qa-payee]").fill("March Savings Boost");
    await session.page.locator("[data-qa-amount]").fill("300.00");
    await session.page.locator("[data-qa-account]").selectOption("checking");
    await session.page.locator("[data-qa-to-account]").selectOption("savings");
    await session.page.locator("[data-qa-submit]").click();

    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "March Savings Boost" }).count(),
      1
    );

    const after = await readBalances();
    assert.notEqual(after.credit, before.credit, "credit balance updated by expense");
    assert.notEqual(after.checking, before.checking, "checking balance updated by income & transfer");
    assert.notEqual(after.savings, before.savings, "savings balance updated by transfer");

    // 4. Reload persists all three Quick-Add entries and updated balances
    await session.page.reload({ waitUntil: "load" });
    await session.page.locator("#tab-transactions").click();
    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "Fresh Market Co-op" }).count(),
      1
    );
    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "Design Consulting" }).count(),
      1
    );
    assert.equal(
      await session.page.locator("[data-tx-row]", { hasText: "March Savings Boost" }).count(),
      1
    );
    assert.deepEqual(await readBalances(), after);
  } finally {
    await session.close();
  }
});

test("Transactions tab and Quick-Add dialog meet WCAG AA contrast, touch targets, and zero horizontal overflow on desktop and mobile in light and dark themes", async () => {
  for (const viewport of ["desktopWide", "mobile"]) {
    const session = await harness.openPoster({
      viewport,
      reducedMotion: true,
      entry: "projects/budgetapp/",
    });

    try {
      await session.page.locator("#tab-transactions").click();

      const verifyTheme = async (themeLabel) => {
        const txMetrics = await session.page.evaluate(() => {
          const card = document.querySelector(".tx-balance-card");
          const cardBg = getComputedStyle(card).backgroundColor;
          const cardName = getComputedStyle(card.querySelector(".tx-balance-name")).color;
          const cardAmt = getComputedStyle(card.querySelector(".tx-balance-amount")).color;
          const primaryBtn = document.querySelector("#panel-transactions [data-open-quick-add]");
          const primaryBg = getComputedStyle(primaryBtn).backgroundColor;
          const primaryColor = getComputedStyle(primaryBtn).color;
          const deleteBtn = document.querySelector("[data-tx-delete]");
          const deleteBg = getComputedStyle(deleteBtn).backgroundColor;
          const deleteColor = getComputedStyle(deleteBtn).color;

          const controls = [
            ...document.querySelectorAll(
              "#panel-transactions [data-open-quick-add], #panel-transactions [data-tx-search], #panel-transactions [data-tx-filter-month], #panel-transactions [data-tx-filter-account], #panel-transactions [data-tx-filter-category]"
            ),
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
            cardBg,
            cardName,
            cardAmt,
            primaryBg,
            primaryColor,
            deleteBg,
            deleteColor,
            controls,
          };
        });

        assert.ok(
          txMetrics.scrollWidth <= txMetrics.innerWidth,
          `expected zero horizontal overflow in Transactions tab at ${viewport} (${themeLabel}), got ${txMetrics.scrollWidth} > ${txMetrics.innerWidth}`
        );

        for (const control of txMetrics.controls) {
          assert.ok(
            control.height >= 44 && control.width >= 44,
            `expected Transactions control "${control.label}" >= 44x44px at ${viewport} (${themeLabel}), got ${control.width.toFixed(1)}x${control.height.toFixed(1)}`
          );
        }

        const pairs = [
          ["Account card name", txMetrics.cardName, txMetrics.cardBg],
          ["Account card balance", txMetrics.cardAmt, txMetrics.cardBg],
          ["Quick-Add primary button", txMetrics.primaryColor, txMetrics.primaryBg],
          ["Delete button", txMetrics.deleteColor, txMetrics.deleteBg],
        ];
        for (const [label, fg, bg] of pairs) {
          const ratio = contrastRatio(fg, bg);
          assert.ok(
            ratio >= 4.5,
            `expected ${label} (${fg} on ${bg}) in ${themeLabel} at ${viewport} >= 4.5:1, got ${ratio.toFixed(2)}:1`
          );
        }

        // Open Quick-Add dialog and check overflow + dialog contrast
        await session.page.locator("#panel-transactions [data-open-quick-add]").click();
        const dialogMetrics = await session.page.evaluate(() => {
          const dialog = document.querySelector("[data-quick-add-dialog]");
          const dialogBg = getComputedStyle(dialog).backgroundColor;
          const titleColor = getComputedStyle(dialog.querySelector("#quick-add-title")).color;
          const submitBtn = dialog.querySelector("[data-qa-submit]");
          const submitBg = getComputedStyle(submitBtn).backgroundColor;
          const submitColor = getComputedStyle(submitBtn).color;
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            dialogBg,
            titleColor,
            submitBg,
            submitColor,
          };
        });

        assert.ok(
          dialogMetrics.scrollWidth <= dialogMetrics.innerWidth,
          `expected zero horizontal overflow with Quick-Add open at ${viewport} (${themeLabel})`
        );
        assert.ok(
          contrastRatio(dialogMetrics.titleColor, dialogMetrics.dialogBg) >= 4.5,
          `expected Quick-Add title contrast >= 4.5:1 in ${themeLabel} at ${viewport}`
        );
        assert.ok(
          contrastRatio(dialogMetrics.submitColor, dialogMetrics.submitBg) >= 4.5,
          `expected Quick-Add submit button contrast >= 4.5:1 in ${themeLabel} at ${viewport}`
        );

        await session.page.keyboard.press("Escape");
      };

      await verifyTheme("light");
      await session.page.locator("[data-theme-toggle]").click();
      await verifyTheme("dark");
    } finally {
      await session.close();
    }
  }
});
