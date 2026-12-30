import test from "node:test";
import assert from "node:assert/strict";

import { createPosterHarness } from "./helpers/poster-harness.mjs";

let harness;

function parseCurrency(text) {
  const match = text.match(/-?\$[\d,]+\.\d{2}/);
  assert.ok(match, `expected currency value in "${text}"`);
  return Number(match[0].replace(/[$,]/g, ""));
}

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

test("Overview displays current-month KPIs, uncategorized indicator, spending breakdown donut, recent activity, and one-click upcoming bill logging", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();

    // 1. Current-month KPIs: Income, Spent, Budget Remaining
    const main = page.locator("main");
    const readKpi = async (label) => {
      const card = main
        .locator("div")
        .filter({ has: page.getByText(label, { exact: true }) })
        .filter({ hasText: /\$[\d,]+\.\d{2}/ })
        .last();
      return parseCurrency(await card.innerText());
    };

    const initialIncome = await readKpi("Income");
    const initialSpent = await readKpi("Spent");
    const initialRemaining = await readKpi("Budget Remaining");

    assert.ok(initialIncome > 0, `expected positive current-month Income, got ${initialIncome}`);
    assert.ok(initialSpent > 0, `expected positive current-month Spent, got ${initialSpent}`);
    assert.ok(
      Number.isFinite(initialRemaining),
      `expected numeric Budget Remaining, got ${initialRemaining}`
    );

    // 2. Uncategorized transaction indicator
    const uncategorizedBanner = main.getByText(/\d+ uncategorized transactions? this month/i);
    await uncategorizedBanner.waitFor({ state: "visible" });

    // 3. Spending Breakdown donut chart
    await page.getByRole("heading", { level: 2, name: "Spending Breakdown" }).waitFor();
    const donutChart = main.locator("svg.recharts-surface").first();
    await donutChart.waitFor({ state: "visible" });
    const donutBox = await donutChart.boundingBox();
    assert.ok(
      donutBox && donutBox.width > 80 && donutBox.height > 80,
      `expected populated Spending Breakdown donut SVG, got ${JSON.stringify(donutBox)}`
    );
    const donutSlices = await donutChart.locator("path.recharts-sector").count();
    assert.ok(donutSlices >= 3, `expected >= 3 spending donut slices, got ${donutSlices}`);

    // 4. Recent Activity list
    await page.getByRole("heading", { level: 2, name: "Recent Activity" }).waitFor();
    await main.getByRole("button", { name: /Trader Joe's/i }).first().waitFor({ state: "visible" });

    // 5. Upcoming Bills & Income with one-click logging
    await page.getByRole("heading", { level: 2, name: "Upcoming Bills & Income" }).waitFor();
    const billRow = main
      .locator("div")
      .filter({ hasText: /Sonic Fiber Internet/i })
      .filter({ has: page.getByRole("button", { name: "Log", exact: true }) })
      .last();
    await billRow.waitFor({ state: "visible" });
    const billAmount = Math.abs(parseCurrency(await billRow.innerText()));
    assert.ok(billAmount > 0, `expected positive bill amount, got ${billAmount}`);

    await billRow.getByRole("button", { name: "Log", exact: true }).click();

    // Verify KPIs update by the logged bill amount
    await page.waitForFunction(
      ({ prevSpent, delta }) => {
        const text = document.querySelector("main")?.innerText ?? "";
        const match = text.match(/Spent[\s\S]*?\$([\d,]+\.\d{2})/);
        if (!match) return false;
        const current = Number(match[1].replace(/,/g, ""));
        return Math.abs(current - (prevSpent + delta)) < 0.01;
      },
      { prevSpent: initialSpent, delta: billAmount }
    );

    const updatedSpent = await readKpi("Spent");
    const updatedRemaining = await readKpi("Budget Remaining");
    assert.ok(
      Math.abs(updatedSpent - (initialSpent + billAmount)) < 0.01,
      `expected Spent to increase from ${initialSpent} by ${billAmount}, got ${updatedSpent}`
    );
    assert.ok(
      Math.abs(updatedRemaining - (initialRemaining - billAmount)) < 0.01,
      `expected Budget Remaining to decrease from ${initialRemaining} by ${billAmount}, got ${updatedRemaining}`
    );

    // Clicking "Review in Transactions" navigates to Transactions filtered to Uncategorized
    await main.getByRole("link", { name: /Review in Transactions/i }).click();
    await page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    assert.match(await page.evaluate(() => window.location.hash), /^#\/transactions/);
  } finally {
    await session.close();
  }
});

test("Budget supports month switching, grouped Expense/Income/Sinking Fund categories with rollover carryover, and inline limit editing updating totals and downstream rollovers", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/budget",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Budget" }).waitFor();
    const main = page.locator("main");

    // 1. Grouped Expense, Sinking Funds, and Income categories
    for (const groupName of [
      "Housing & Utilities",
      "Daily Living",
      "Sinking Funds",
      "Lifestyle & Health",
      "Income",
    ]) {
      await page.getByRole("heading", { level: 2, name: groupName }).waitFor({ state: "visible" });
    }

    // Verify rollover carryover is shown in summary and in Sinking Funds
    await main.getByText(/\+\s*\$[\d,]+\.\d{2}\s+rollover/i).waitFor({ state: "visible" });

    // Capture current month label and initial Monthly Budget
    const monthLabelLocator = main.getByText(/^[A-Z][a-z]+ \d{4}$/).first();
    const currentMonthLabel = (await monthLabelLocator.innerText()).trim();

    const monthlyBudgetCard = main.locator("text=Monthly Budget").first().locator("..");
    const initialMonthlyBudget = parseCurrency(await monthlyBudgetCard.innerText());

    // 2. Month switching (previous -> verify change -> back to current)
    await main.getByRole("button", { name: "Previous month" }).click();
    await page.waitForFunction(
      (prevLabel) => {
        const text = document.querySelector("main")?.innerText ?? "";
        return !text.includes(prevLabel);
      },
      currentMonthLabel
    );
    const prevMonthLabel = (await monthLabelLocator.innerText()).trim();
    assert.notEqual(prevMonthLabel, currentMonthLabel, "expected Previous month to switch months");

    await main.getByRole("button", { name: "Next month" }).click();
    await main.getByText(currentMonthLabel, { exact: true }).first().waitFor({ state: "visible" });

    // 3. Inline monthly limit editing on a rollover Sinking Fund (Travel Fund)
    // First check downstream (next) month's Monthly Budget before editing
    await main.getByRole("button", { name: "Next month" }).click();
    await page.waitForFunction(
      (prevLabel) => {
        const text = document.querySelector("main")?.innerText ?? "";
        return !text.includes(prevLabel);
      },
      currentMonthLabel
    );
    const nextMonthBudgetBefore = parseCurrency(await monthlyBudgetCard.innerText());

    // Return to current month
    await main.getByRole("button", { name: "Previous month" }).click();
    await main.getByText(currentMonthLabel, { exact: true }).first().waitFor({ state: "visible" });

    // Find Travel Fund's inline limit button and increase by $100
    const travelRow = main
      .locator("div")
      .filter({ has: page.getByRole("button", { name: "Edit Travel Fund category" }) })
      .filter({ has: page.locator("button", { hasText: /^\$[\d,]+\.\d{2}$/ }) })
      .last();
    const limitButton = travelRow
      .locator("button")
      .filter({ hasText: /^\$[\d,]+\.\d{2}$/ })
      .first();
    const oldLimit = parseCurrency(await limitButton.innerText());
    const newLimit = oldLimit + 100;

    await limitButton.click();
    const inlineInput = travelRow.locator("input").first();
    await inlineInput.waitFor({ state: "visible" });
    await inlineInput.fill(String(newLimit));
    await inlineInput.press("Enter");

    // Verify current month's Monthly Budget increased by $100
    await page.waitForFunction(
      (expected) => {
        const text = document.querySelector("main")?.innerText ?? "";
        const match = text.match(/Monthly Budget\s*\$([\d,]+\.\d{2})/);
        if (!match) return false;
        return Math.abs(Number(match[1].replace(/,/g, "")) - expected) < 0.01;
      },
      initialMonthlyBudget + 100
    );

    const updatedMonthlyBudget = parseCurrency(await monthlyBudgetCard.innerText());
    assert.ok(
      Math.abs(updatedMonthlyBudget - (initialMonthlyBudget + 100)) < 0.01,
      `expected Monthly Budget to increase by $100 (${initialMonthlyBudget} -> ${initialMonthlyBudget + 100}), got ${updatedMonthlyBudget}`
    );

    // Navigate to next month and verify downstream rollover carryover increased by $100
    await main.getByRole("button", { name: "Next month" }).click();
    await page.waitForFunction(
      (expected) => {
        const text = document.querySelector("main")?.innerText ?? "";
        const match = text.match(/Monthly Budget\s*\$([\d,]+\.\d{2})/);
        if (!match) return false;
        return Math.abs(Number(match[1].replace(/,/g, "")) - expected) < 0.01;
      },
      nextMonthBudgetBefore + 100
    );

    const nextMonthBudgetAfter = parseCurrency(await monthlyBudgetCard.innerText());
    assert.ok(
      Math.abs(nextMonthBudgetAfter - (nextMonthBudgetBefore + 100)) < 0.01,
      `expected downstream month Monthly Budget to reflect +$100 rollover (${nextMonthBudgetBefore} -> ${nextMonthBudgetBefore + 100}), got ${nextMonthBudgetAfter}`
    );
  } finally {
    await session.close();
  }
});

test("Transactions & Quick-Add support search/filter, drawer edit/split/rule/delete, Quick-Add via button and N shortcut for Expense/Income/Transfer, CSV export, and sample CSV import", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/transactions",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    const main = page.locator("main");

    // 1. Quick-Add via button: Expense
    await page.locator("aside").getByRole("button", { name: /Add Transaction/i }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByLabel(/Amount/i).fill("40.00");
    await dialog.getByLabel(/Payee/i).fill("Workflow Expense Coffee");
    await dialog.getByLabel(/Category/i).selectOption({ label: "Coffee & Cafes" });
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });
    await main.getByText("Workflow Expense Coffee").first().waitFor({ state: "visible" });

    // 2. Quick-Add via 'N' keyboard shortcut: Income
    await page.locator("h1").click();
    await page.keyboard.press("n");
    dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("button", { name: /^income$/i }).click();
    await dialog.getByLabel(/Amount/i).fill("250.00");
    await dialog.getByLabel(/Payee/i).fill("Workflow Bonus Income");
    await dialog.getByLabel(/Category/i).selectOption({ label: "Freelance & Side Projects" });
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });
    await main.getByText("Workflow Bonus Income").first().waitFor({ state: "visible" });

    // 3. Quick-Add via 'N' keyboard shortcut: Transfer
    await page.locator("h1").click();
    await page.keyboard.press("n");
    dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("button", { name: /^transfer$/i }).click();
    await dialog.getByLabel(/Amount/i).fill("125.00");
    await dialog.getByLabel(/From Account/i).selectOption({ label: "Primary Checking" });
    await dialog.getByLabel(/To Account/i).selectOption({ label: "High-Yield Savings" });
    await dialog.getByLabel(/Description/i).fill("Workflow Savings Transfer");
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });
    await main.getByText("Workflow Savings Transfer").first().waitFor({ state: "visible" });

    // 4. Search and filter controls
    const searchInput = main.getByRole("textbox", { name: "Search payee or notes" });
    await searchInput.fill("Workflow Expense");
    await main.getByText("Workflow Bonus Income").waitFor({ state: "hidden" });
    await main.getByText("Workflow Expense Coffee").first().waitFor({ state: "visible" });
    await searchInput.fill("");
    await main.getByText("Workflow Bonus Income").first().waitFor({ state: "visible" });

    // Category filter
    const categoryFilter = main.getByLabel("Filter by category");
    await categoryFilter.selectOption({ label: "Coffee & Cafes" });
    await main.getByText("Workflow Bonus Income").waitFor({ state: "hidden" });
    await main.getByText("Workflow Expense Coffee").first().waitFor({ state: "visible" });
    await categoryFilter.selectOption({ label: "All categories" });
    await main.getByText("Workflow Bonus Income").first().waitFor({ state: "visible" });

    // Account filter
    const accountFilter = main.getByLabel("Filter by account");
    await accountFilter.selectOption({ label: "Primary Checking" });
    await main.getByText("Workflow Savings Transfer").first().waitFor({ state: "visible" });
    await accountFilter.selectOption({ label: "All accounts" });

    // Uncategorized filter toggle
    await main.getByRole("button", { name: "Uncategorized", exact: true }).click();
    await main.getByText("Workflow Expense Coffee").waitFor({ state: "hidden" });
    await main.getByText("Venmo — Alex Chen").first().waitFor({ state: "visible" });
    await main.getByRole("button", { name: "Uncategorized", exact: true }).click();
    await main.getByText("Workflow Expense Coffee").first().waitFor({ state: "visible" });

    // Transfers filter toggle
    await main.getByRole("button", { name: "Transfers", exact: true }).click();
    await main.getByText("Workflow Expense Coffee").waitFor({ state: "hidden" });
    await main.getByText("Workflow Savings Transfer").first().waitFor({ state: "visible" });
    await main.getByRole("button", { name: "Transfers", exact: true }).click();
    await main.getByText("Workflow Expense Coffee").first().waitFor({ state: "visible" });

    // 5. Transaction drawer: edit, split, create auto-categorization rule, delete
    await main.getByRole("button", { name: /Workflow Expense Coffee/i }).first().click();
    const drawer = page.getByRole("dialog", { name: "Edit Transaction" });
    await drawer.waitFor({ state: "visible" });

    // Edit payee and notes
    await drawer.getByLabel(/Payee/i).fill("Workflow Edited Coffee");
    await drawer.getByLabel(/Notes/i).fill("Edited via drawer E2E");
    await drawer.getByRole("button", { name: /Save Changes/i }).click();
    await drawer.waitFor({ state: "hidden" });
    await main.getByText("Workflow Edited Coffee").first().waitFor({ state: "visible" });

    // Create auto-categorization rule from drawer
    await main.getByRole("button", { name: /Workflow Edited Coffee/i }).first().click();
    await drawer.waitFor({ state: "visible" });
    await drawer
      .getByRole("button", { name: /Create auto-categorization rule for/i })
      .click();
    const ruleDialog = page.getByRole("dialog", { name: "New Categorization Rule" });
    await ruleDialog.waitFor({ state: "visible" });
    await ruleDialog.getByRole("button", { name: /Create Rule|Save Rule/i }).click();
    await ruleDialog.waitFor({ state: "hidden" });

    // Split across categories in drawer
    await drawer.getByRole("button", { name: "Category Split" }).click();
    await drawer.getByLabel("Split line 1 category").selectOption({ label: "Coffee & Cafes" });
    await drawer.getByLabel("Split line 1 amount").fill("25.00");
    await drawer.getByLabel("Split line 2 category").selectOption({ label: "Dining Out" });
    await drawer.getByLabel("Split line 2 amount").fill("15.00");
    await drawer.getByRole("button", { name: /Save Changes/i }).click();
    await drawer.waitFor({ state: "hidden" });
    await main
      .getByRole("button", { name: /Workflow Edited Coffee/i })
      .first()
      .waitFor({ state: "visible" });

    // Delete from drawer
    await main.getByRole("button", { name: /Workflow Edited Coffee/i }).first().click();
    await drawer.waitFor({ state: "visible" });
    await drawer.getByRole("button", { name: "Delete", exact: true }).click();
    // Handle confirmation button if shown
    const confirmDelete = drawer.getByRole("button", { name: /Confirm|Yes|Delete/i }).last();
    if (await confirmDelete.isVisible()) {
      await confirmDelete.click();
    }
    await drawer.waitFor({ state: "hidden" });
    assert.equal(
      await main.getByText("Workflow Edited Coffee").count(),
      0,
      "expected deleted transaction to be removed from the list"
    );

    // 6. CSV Export
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      main.getByRole("button", { name: /Export CSV/i }).click(),
    ]);
    assert.match(download.suggestedFilename(), /\.csv$/i, "expected exported file to be a .csv");
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const csvContent = Buffer.concat(chunks).toString("utf8");
    assert.match(csvContent, /Date,Payee|Date.*Amount/i, "expected CSV header row");
    assert.match(csvContent, /Trader Joe's/, "expected seeded transactions in exported CSV");

    // 7. CSV Import Wizard using demo sample CSV
    await main.getByRole("button", { name: /Import CSV \/ OFX/i }).click();
    const importDialog = page.getByRole("dialog");
    await importDialog.waitFor({ state: "visible" });
    await importDialog.locator('button[data-demo-sample-csv="true"]').click();
    await importDialog.getByRole("button", { name: /^Continue$/i }).click();
    await importDialog.getByRole("button", { name: /Preview Transactions/i }).click();
    await importDialog.getByRole("button", { name: /Import \d+ Transactions?/i }).click();
    await importDialog.waitFor({ state: "hidden" });

    // Sample CSV includes "Neighborhood Hardware"
    await main.getByText(/Neighborhood Hardware/i).first().waitFor({ state: "visible" });
  } finally {
    await session.close();
  }
});

test("Accounts shows cash/credit balance summaries with transfer entry, and Trends renders populated 6-month and 12-month cashflow and category charts", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/accounts",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Accounts" }).waitFor();
    const main = page.locator("main");

    // 1. Cash / Credit / Net Balance summaries
    const readSummaryCard = async (label) => {
      const card = main.getByText(label, { exact: true }).first().locator("..");
      return parseCurrency(await card.innerText());
    };

    const initialCash = await readSummaryCard("Total Cash");
    const initialCredit = await readSummaryCard("Credit Cards");
    const initialNet = await readSummaryCard("Net Balance");

    assert.ok(initialCash > 0, `expected positive Total Cash, got ${initialCash}`);
    assert.ok(initialCredit < 0, `expected negative Credit Cards balance, got ${initialCredit}`);
    assert.ok(
      Math.abs(initialCash + initialCredit - initialNet) < 0.01,
      `expected Net Balance (${initialNet}) to equal Total Cash (${initialCash}) + Credit Cards (${initialCredit})`
    );

    const readAccountBalance = async (accountName) => {
      const card = main
        .locator("div")
        .filter({ has: page.getByText(accountName, { exact: true }) })
        .filter({ hasText: /Opening:/ })
        .last();
      return parseCurrency(await card.innerText());
    };

    const checkingBefore = await readAccountBalance("Primary Checking");
    const savingsBefore = await readAccountBalance("High-Yield Savings");

    // 2. Transfer entry from Accounts
    await main.getByRole("button", { name: /^Transfer$/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByLabel(/Amount/i).fill("200.00");
    await dialog.getByLabel(/From Account/i).selectOption({ label: "Primary Checking" });
    await dialog.getByLabel(/To Account/i).selectOption({ label: "High-Yield Savings" });
    await dialog.getByLabel(/Description/i).fill("Accounts E2E Transfer");
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });

    await page.waitForFunction(
      ({ expected }) => {
        const text = document.querySelector("main")?.innerText ?? "";
        const match = text.match(/Primary Checking[\s\S]*?\$([\d,]+\.\d{2})/);
        if (!match) return false;
        return Math.abs(Number(match[1].replace(/,/g, "")) - expected) < 0.01;
      },
      { expected: checkingBefore - 200 }
    );

    const checkingAfter = await readAccountBalance("Primary Checking");
    const savingsAfter = await readAccountBalance("High-Yield Savings");
    const cashAfter = await readSummaryCard("Total Cash");
    const netAfter = await readSummaryCard("Net Balance");

    assert.ok(
      Math.abs(checkingAfter - (checkingBefore - 200)) < 0.01,
      `expected Primary Checking to decrease by $200 (${checkingBefore} -> ${checkingAfter})`
    );
    assert.ok(
      Math.abs(savingsAfter - (savingsBefore + 200)) < 0.01,
      `expected High-Yield Savings to increase by $200 (${savingsBefore} -> ${savingsAfter})`
    );
    assert.ok(
      Math.abs(cashAfter - initialCash) < 0.01,
      `expected Total Cash to stay unchanged after cash-to-cash transfer`
    );
    assert.ok(
      Math.abs(netAfter - initialNet) < 0.01,
      `expected Net Balance to stay unchanged after transfer`
    );

    // 3. Navigate to Trends and verify 6-month and 12-month charts
    await page.locator("aside").getByRole("link", { name: "Trends", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Trends" }).waitFor();
    await page.getByRole("heading", { level: 2, name: "Monthly Cashflow" }).waitFor();
    await page.getByRole("heading", { level: 2, name: "Category Share" }).waitFor();

    const assertPopulatedCharts = async (label) => {
      const charts = main.locator("svg.recharts-surface");
      const count = await charts.count();
      assert.ok(count >= 3, `expected >= 3 Recharts SVGs on Trends (${label}), got ${count}`);
      for (let i = 0; i < count; i++) {
        const box = await charts.nth(i).boundingBox();
        assert.ok(
          box && box.width > 80 && box.height > 80,
          `expected chart #${i} on Trends (${label}) to have non-zero dimensions, got ${JSON.stringify(box)}`
        );
      }
    };

    const sixMonthIncome = await readSummaryCard("Total Income");
    const sixMonthSpent = await readSummaryCard("Total Spent");
    assert.ok(sixMonthIncome > 0, `expected positive 6-month Total Income, got ${sixMonthIncome}`);
    assert.ok(sixMonthSpent > 0, `expected positive 6-month Total Spent, got ${sixMonthSpent}`);
    await assertPopulatedCharts("6 Months");

    // Switch to 12 Months
    await main.getByRole("button", { name: "12 Months", exact: true }).click();
    await page.waitForFunction(
      (prevIncome) => {
        const text = document.querySelector("main")?.innerText ?? "";
        const match = text.match(/Total Income\s*\$([\d,]+\.\d{2})/);
        if (!match) return false;
        return Number(match[1].replace(/,/g, "")) > prevIncome;
      },
      sixMonthIncome
    );

    const twelveMonthIncome = await readSummaryCard("Total Income");
    const twelveMonthSpent = await readSummaryCard("Total Spent");
    assert.ok(
      twelveMonthIncome > sixMonthIncome,
      `expected 12-month Total Income (${twelveMonthIncome}) > 6-month (${sixMonthIncome})`
    );
    assert.ok(
      twelveMonthSpent > sixMonthSpent,
      `expected 12-month Total Spent (${twelveMonthSpent}) > 6-month (${sixMonthSpent})`
    );
    await assertPopulatedCharts("12 Months");

    // Click Groceries row in Category Share to inspect its monthly trend
    await main.getByRole("button", { name: /Groceries/i }).first().click();
    await page
      .getByRole("heading", { level: 2, name: /Groceries — Monthly Trend/i })
      .waitFor({ state: "visible" });
  } finally {
    await session.close();
  }
});

test("Settings end-user tabs work and host/owner-only server admin features are absent or unavailable", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/settings",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
    const main = page.locator("main");

    // 1. Confirm only the 4 end-user tabs are present and host/owner-only admin UI is absent
    const tabLabels = (await main.getByRole("tab").allInnerTexts()).map((t) => t.trim());
    assert.deepEqual(
      tabLabels,
      ["Categories", "Rules", "Recurring", "Preferences & Imports"],
      `expected only end-user Settings tabs, got ${JSON.stringify(tabLabels)}`
    );
    const pageText = (await page.locator("body").innerText()).toLowerCase();
    for (const forbidden of [
      "household members",
      "member admin",
      "invite member",
      "sqlite",
      "download backup",
      "database backup",
      "owner db inspector",
      "database inspector",
      "sign in",
      "log out",
      "tailscale",
      "authelia",
    ]) {
      assert.equal(
        pageText.includes(forbidden),
        false,
        `expected host/owner-only feature "${forbidden}" to be absent from Settings`
      );
    }

    // 2. Categories tab works
    await main.getByRole("tab", { name: "Categories", exact: true }).click();
    await main.getByRole("heading", { level: 3, name: "Housing & Utilities" }).waitFor();
    await main.getByRole("heading", { level: 3, name: "Sinking Funds" }).waitFor();
    await main.getByRole("button", { name: /New Group/i }).click();
    const newGroupDialog = page.getByRole("dialog");
    await newGroupDialog.waitFor({ state: "visible" });
    await newGroupDialog.getByRole("button", { name: /Cancel/i }).click();
    await newGroupDialog.waitFor({ state: "hidden" });

    // 3. Rules tab works (lists seeded rules and supports creating a new rule)
    await main.getByRole("tab", { name: "Rules", exact: true }).click();
    await main.getByText(/trader joe's/i).first().waitFor({ state: "visible" });
    await main.getByRole("button", { name: /Apply to Uncategorized/i }).waitFor({
      state: "visible",
    });
    await main.getByRole("button", { name: /New Rule/i }).click();
    const ruleDialog = page.getByRole("dialog", { name: /New Categorization Rule/i });
    await ruleDialog.waitFor({ state: "visible" });
    await ruleDialog.getByRole("textbox").first().fill("workflow matcha bar");
    await ruleDialog.locator("select").last().selectOption({ label: "Coffee & Cafes" });
    await ruleDialog.getByRole("button", { name: /Create Rule|Save Rule/i }).click();
    await ruleDialog.waitFor({ state: "hidden" });
    await main.getByText(/workflow matcha bar/i).first().waitFor({ state: "visible" });

    // 4. Recurring tab works
    await main.getByRole("tab", { name: "Recurring", exact: true }).click();
    await main.getByText(/Northstar Labs Payroll/i).first().waitFor({ state: "visible" });
    await main.getByText(/Sonic Fiber Internet/i).first().waitFor({ state: "visible" });
    await main.getByRole("button", { name: /New Recurring Item/i }).click();
    const recurringDialog = page.getByRole("dialog");
    await recurringDialog.waitFor({ state: "visible" });
    await recurringDialog.getByRole("button", { name: /Cancel/i }).click();
    await recurringDialog.waitFor({ state: "hidden" });

    // 5. Preferences & Imports tab works (Display Currency + Saved CSV Import Profiles)
    await main.getByRole("tab", { name: "Preferences & Imports", exact: true }).click();
    await main.getByText(/Display Currency/i).waitFor({ state: "visible" });
    await main.getByText(/Saved CSV Import Profiles/i).waitFor({ state: "visible" });
    await main.getByText(/Primary Checking CSV/i).waitFor({ state: "visible" });

    const currencySelect = main.locator("select").first();
    await currencySelect.selectOption("EUR");
    await page.waitForFunction(
      () => document.querySelector("main select")?.value === "EUR"
    );
    assert.equal(await currencySelect.inputValue(), "EUR", "expected Display Currency to update");

    // Verify no SQLite backup or admin controls appeared on Preferences & Imports either
    const prefsText = (await main.innerText()).toLowerCase();
    assert.equal(prefsText.includes("sqlite"), false, "expected no SQLite backup in Preferences");
    assert.equal(prefsText.includes("backup"), false, "expected no DB backup in Preferences");

    // 6. Owner DB Inspector route is unavailable and redirects cleanly to Overview
    await page.evaluate(() => {
      window.location.hash = "#/owner/data";
    });
    await page.getByRole("heading", { level: 1, name: "Overview" }).waitFor({ state: "visible" });
    assert.match(
      await page.evaluate(() => window.location.hash),
      /^(?:#\/?)?$/,
      "expected #/owner/data to redirect to Overview in demo mode"
    );
  } finally {
    await session.close();
  }
});

test("Mutations persist in localStorage across page reload and Reset Demo restores the clean 12-month seeded dataset", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    entry: "projects/budgetapp/#/transactions",
  });

  try {
    const { page } = session;
    await page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    const main = page.locator("main");

    // 1. Mutate Transactions via Quick-Add
    await page.locator("aside").getByRole("button", { name: /Add Transaction/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByLabel(/Amount/i).fill("18.75");
    await dialog.getByLabel(/Payee/i).fill("Persistence Sentinel Espresso");
    await dialog.getByLabel(/Category/i).selectOption({ label: "Coffee & Cafes" });
    await dialog.getByRole("button", { name: /Save Transaction/i }).click();
    await dialog.waitFor({ state: "hidden" });
    await main.getByText("Persistence Sentinel Espresso").first().waitFor({ state: "visible" });

    // 2. Mutate Budget inline monthly limit (Groceries: $600 -> $650)
    await page.locator("aside").getByRole("link", { name: "Budget", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Budget" }).waitFor();

    const groceriesRow = main
      .locator("div")
      .filter({ has: page.getByRole("button", { name: "Edit Groceries category" }) })
      .filter({ has: page.locator("button", { hasText: /^\$[\d,]+\.\d{2}$/ }) })
      .last();
    const groceriesLimitBtn = groceriesRow
      .locator("button")
      .filter({ hasText: /^\$[\d,]+\.\d{2}$/ })
      .first();
    const originalGroceriesLimit = parseCurrency(await groceriesLimitBtn.innerText());
    const mutatedGroceriesLimit = originalGroceriesLimit + 50;

    await groceriesLimitBtn.click();
    const inlineInput = groceriesRow.locator("input").first();
    await inlineInput.waitFor({ state: "visible" });
    await inlineInput.fill(String(mutatedGroceriesLimit));
    await inlineInput.press("Enter");
    await groceriesRow
      .getByRole("button", { name: `$${mutatedGroceriesLimit.toFixed(2)}` })
      .waitFor({ state: "visible" });

    // Verify localStorage holds the persisted demo state
    const storedBeforeReload = await page.evaluate(() =>
      window.localStorage.getItem("budgetapp-demo-state-v1")
    );
    assert.ok(
      storedBeforeReload && storedBeforeReload.includes("Persistence Sentinel Espresso"),
      "expected mutations to be persisted in localStorage"
    );

    // 3. Reload the page and verify both mutations survive
    await page.reload({ waitUntil: "load" });
    await page.getByRole("heading", { level: 1, name: "Budget" }).waitFor();
    await groceriesRow
      .getByRole("button", { name: `$${mutatedGroceriesLimit.toFixed(2)}` })
      .waitFor({ state: "visible" });

    await page.locator("aside").getByRole("link", { name: "Transactions", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Transactions" }).waitFor();
    await main.getByText("Persistence Sentinel Espresso").first().waitFor({ state: "visible" });

    // 4. Click Reset Demo and verify clean 12-month seeded dataset is restored
    const topBar = page.getByRole("region", { name: "Project Demo bar" });
    await topBar.getByRole("button", { name: /Reset Demo/i }).click();
    await page
      .getByText("Demo data reset to fresh 12-month sample.")
      .waitFor({ state: "visible" });

    await main.getByText("Persistence Sentinel Espresso").waitFor({ state: "hidden" });

    // Verify Budget limit restored to original seeded value
    await page.locator("aside").getByRole("link", { name: "Budget", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Budget" }).waitFor();
    await groceriesRow
      .getByRole("button", { name: `$${originalGroceriesLimit.toFixed(2)}` })
      .waitFor({ state: "visible" });

    // Verify 12-month seeded dataset is intact on Trends
    await page.locator("aside").getByRole("link", { name: "Trends", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Trends" }).waitFor();
    await main.getByRole("button", { name: "12 Months", exact: true }).click();
    await main.getByText(/Across 12 months/i).waitFor({ state: "visible" });
    const incomeCard = main.getByText("Total Income", { exact: true }).first().locator("..");
    assert.ok(
      parseCurrency(await incomeCard.innerText()) > 0,
      "expected populated 12-month seeded dataset after Reset Demo"
    );
  } finally {
    await session.close();
  }
});
