import test from "node:test";
import assert from "node:assert/strict";

import {
  createBudgetStore,
  filterTransactions,
  formatCents,
  parseDollarsToCents,
} from "../projects/budgetapp/state.js";

test("formatCents and parseDollarsToCents use exact integer-cent arithmetic", () => {
  assert.equal(formatCents(0), "$0.00");
  assert.equal(formatCents(55000), "$550.00");
  assert.equal(formatCents(123456), "$1,234.56");
  assert.equal(formatCents(-4000), "-$40.00");
  assert.equal(formatCents(6000, { signed: true }), "+$60.00");
  assert.equal(formatCents(-2500, { signed: true }), "-$25.00");
  assert.equal(formatCents(0, { signed: true }), "$0.00");

  assert.equal(parseDollarsToCents("550"), 55000);
  assert.equal(parseDollarsToCents("550.5"), 55050);
  assert.equal(parseDollarsToCents("$1,250.25"), 125025);
  assert.equal(parseDollarsToCents("0.01"), 1);
  assert.equal(parseDollarsToCents("19.99"), 1999);
  assert.equal(parseDollarsToCents("-10"), null);
  assert.equal(parseDollarsToCents("abc"), null);
  assert.equal(parseDollarsToCents("12.345"), null);
});

test("seeded household dataset spans three consecutive months with deterministic rollover propagation", () => {
  const store = createBudgetStore({ storage: null });
  const months = store.getMonths();

  assert.deepEqual(months, ["2025-01", "2025-02", "2025-03"]);
  assert.equal(store.getActiveMonth(), "2025-03");

  const jan = store.getMonthBudget("2025-01");
  const feb = store.getMonthBudget("2025-02");
  const mar = store.getMonthBudget("2025-03");

  // Groceries: limit $550/mo; Jan spent $490 -> +$60 rollover to Feb; Feb spent $580 -> +$30 rollover to Mar; Mar spent $485 -> $95 remaining (amber)
  const findCat = (budget, id) =>
    budget.groups.flatMap((g) => g.categories).find((c) => c.id === id);

  const janGroceries = findCat(jan, "groceries");
  const febGroceries = findCat(feb, "groceries");
  const marGroceries = findCat(mar, "groceries");

  assert.equal(janGroceries.limitCents, 55000);
  assert.equal(janGroceries.rolloverCents, 0);
  assert.equal(janGroceries.spentCents, 49000);
  assert.equal(janGroceries.remainingCents, 6000);

  assert.equal(febGroceries.rolloverCents, 6000);
  assert.equal(febGroceries.availableCents, 61000);
  assert.equal(febGroceries.spentCents, 58000);
  assert.equal(febGroceries.remainingCents, 3000);

  assert.equal(marGroceries.rolloverCents, 3000);
  assert.equal(marGroceries.availableCents, 58000);
  assert.equal(marGroceries.spentCents, 48500);
  assert.equal(marGroceries.remainingCents, 9500);
  assert.equal(marGroceries.status, "amber");

  // Dining Out: limit $240/mo; Jan spent $265 -> -$25; Feb spent $250 -> -$35; Mar spent $245 -> -$40 (terracotta)
  const marDining = findCat(mar, "dining");
  assert.equal(marDining.rolloverCents, -3500);
  assert.equal(marDining.availableCents, 20500);
  assert.equal(marDining.spentCents, 24500);
  assert.equal(marDining.remainingCents, -4000);
  assert.equal(marDining.status, "terracotta");

  // Transit: healthy sage status in March
  const marTransit = findCat(mar, "transit");
  assert.equal(marTransit.status, "sage");
  assert.ok(marTransit.remainingCents > 0);
});

test("setCategoryLimit recalculates remaining, status, group/month totals, and downstream rollovers", () => {
  const store = createBudgetStore({ storage: null });
  const findCat = (budget, id) =>
    budget.groups.flatMap((g) => g.categories).find((c) => c.id === id);

  // Increase January Dining Out limit from $240 to $300 (+$60)
  // Jan Dining: limit $300, spent $265 -> remaining +$35 (was -$25)
  // Feb Dining: limit $240, rollover +$35, available $275, spent $250 -> remaining +$25 (was -$35)
  // Mar Dining: limit $240, rollover +$25, available $265, spent $245 -> remaining +$20 (was -$40, terracotta -> amber)
  const changed = store.setCategoryLimit("2025-01", "dining", 30000);
  assert.equal(changed, true);

  const jan = store.getMonthBudget("2025-01");
  const feb = store.getMonthBudget("2025-02");
  const mar = store.getMonthBudget("2025-03");

  assert.equal(findCat(jan, "dining").remainingCents, 3500);
  assert.equal(findCat(feb, "dining").rolloverCents, 3500);
  assert.equal(findCat(feb, "dining").remainingCents, 2500);
  assert.equal(findCat(mar, "dining").rolloverCents, 2500);
  assert.equal(findCat(mar, "dining").remainingCents, 2000);
  assert.equal(findCat(mar, "dining").status, "amber");

  // Group totals and month totals match sum of categories
  const lifestyleMar = mar.groups.find((g) => g.id === "lifestyle");
  const expectedLifestyleRemaining = lifestyleMar.categories.reduce(
    (sum, c) => sum + c.remainingCents,
    0
  );
  assert.equal(lifestyleMar.totals.remainingCents, expectedLifestyleRemaining);
  assert.equal(
    mar.totals.remainingCents,
    mar.groups.reduce((sum, g) => sum + g.totals.remainingCents, 0)
  );
});

test("state persists to storage across store instances, falls back gracefully when storage throws, and reset restores seed", () => {
  const backing = new Map();
  const mockStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
    removeItem: (k) => backing.delete(k),
  };

  const storeA = createBudgetStore({ storage: mockStorage });
  storeA.setActiveMonth("2025-02");
  storeA.setCategoryLimit("2025-02", "groceries", 65000);

  // New store instance reading same storage restores edits
  const storeB = createBudgetStore({ storage: mockStorage });
  assert.equal(storeB.getActiveMonth(), "2025-02");
  const febGroceries = storeB
    .getMonthBudget("2025-02")
    .groups.flatMap((g) => g.categories)
    .find((c) => c.id === "groceries");
  assert.equal(febGroceries.limitCents, 65000);

  // Reset restores original seed and clears persisted key
  storeB.reset();
  assert.equal(storeB.getActiveMonth(), "2025-03");
  const restoredFebGroceries = storeB
    .getMonthBudget("2025-02")
    .groups.flatMap((g) => g.categories)
    .find((c) => c.id === "groceries");
  assert.equal(restoredFebGroceries.limitCents, 55000);
  assert.equal(backing.size, 0);

  // Throwing storage degrades gracefully to in-memory
  const throwingStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  const fallbackStore = createBudgetStore({ storage: throwingStorage });
  assert.equal(fallbackStore.setCategoryLimit("2025-03", "transit", 20000), true);
  assert.equal(
    fallbackStore
      .getMonthBudget("2025-03")
      .groups.flatMap((g) => g.categories)
      .find((c) => c.id === "transit").limitCents,
    20000
  );
  fallbackStore.reset();
  assert.equal(
    fallbackStore
      .getMonthBudget("2025-03")
      .groups.flatMap((g) => g.categories)
      .find((c) => c.id === "transit").limitCents,
    16000
  );
});

test("addTransaction supports expense, income, and transfer and recalculates account balances, budgets, and downstream rollovers", () => {
  const store = createBudgetStore({ storage: null });
  const getBal = (id) => store.getAccountBalances().find((a) => a.id === id).balanceCents;
  const getCat = (month, id) =>
    store
      .getMonthBudget(month)
      .groups.flatMap((g) => g.categories)
      .find((c) => c.id === id);

  const initialChecking = getBal("checking");
  const initialSavings = getBal("savings");
  const initialCredit = getBal("credit");
  const initialJanGroceriesSpent = getCat("2025-01", "groceries").spentCents;
  const initialMarGroceriesRollover = getCat("2025-03", "groceries").rolloverCents;

  // 1. Expense in January reduces credit balance, increases Jan groceries spent, and reduces Mar rollover by $50
  const expense = store.addTransaction({
    date: "2025-01-29",
    type: "expense",
    accountId: "credit",
    categoryId: "groceries",
    payee: "Green Valley Market",
    notes: "Organic fruit box",
    amountCents: 5000,
  });
  assert.ok(expense && expense.id, "expected created expense transaction");
  assert.equal(expense.month, "2025-01");
  assert.equal(getBal("credit"), initialCredit - 5000);
  assert.equal(getCat("2025-01", "groceries").spentCents, initialJanGroceriesSpent + 5000);
  assert.equal(getCat("2025-03", "groceries").rolloverCents, initialMarGroceriesRollover - 5000);

  // 2. Income increases checking balance without changing budget spent
  const income = store.addTransaction({
    date: "2025-03-26",
    type: "income",
    accountId: "checking",
    payee: "Freelance Design",
    notes: "Logo refresh",
    amountCents: 40000,
  });
  assert.ok(income && income.id, "expected created income transaction");
  assert.equal(income.categoryId, null);
  assert.equal(getBal("checking"), initialChecking + 40000);

  // 3. Transfer moves money between checking and savings without affecting budget spent
  const transfer = store.addTransaction({
    date: "2025-03-27",
    type: "transfer",
    accountId: "checking",
    toAccountId: "savings",
    payee: "Savings Top-Up",
    notes: "Extra cushion",
    amountCents: 25000,
  });
  assert.ok(transfer && transfer.id, "expected created transfer transaction");
  assert.equal(transfer.categoryId, null);
  assert.equal(getBal("checking"), initialChecking + 40000 - 25000);
  assert.equal(getBal("savings"), initialSavings + 25000);

  // 4. Rejects invalid inputs cleanly
  assert.equal(
    store.addTransaction({
      date: "2025-03-27",
      type: "expense",
      accountId: "credit",
      categoryId: "groceries",
      payee: "   ",
      amountCents: 1000,
    }),
    null,
    "rejects blank payee"
  );
  assert.equal(
    store.addTransaction({
      date: "2025-03-27",
      type: "expense",
      accountId: "credit",
      categoryId: "groceries",
      payee: "Test",
      amountCents: 0,
    }),
    null,
    "rejects zero amount"
  );
  assert.equal(
    store.addTransaction({
      date: "2025-03-27",
      type: "transfer",
      accountId: "checking",
      toAccountId: "checking",
      payee: "Self Transfer",
      amountCents: 1000,
    }),
    null,
    "rejects transfer to same account"
  );
  assert.equal(
    store.addTransaction({
      date: "2024-12-15",
      type: "expense",
      accountId: "credit",
      categoryId: "groceries",
      payee: "Old Date",
      amountCents: 1000,
    }),
    null,
    "rejects date outside the 3 demo months"
  );
});

test("updateTransactionCategory and deleteTransaction recalculate balances, budgets, downstream rollovers, and persist", () => {
  const backing = new Map();
  const mockStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
    removeItem: (k) => backing.delete(k),
  };
  const store = createBudgetStore({ storage: mockStorage });
  const getBal = (id) => store.getAccountBalances().find((a) => a.id === id).balanceCents;
  const getCat = (month, id) =>
    store
      .getMonthBudget(month)
      .groups.flatMap((g) => g.categories)
      .find((c) => c.id === id);

  // tx-2025-01-04 is $145.00 in Jan dining on credit
  const beforeCredit = getBal("credit");
  const beforeMarDiningRollover = getCat("2025-03", "dining").rolloverCents;
  const beforeMarHomeRollover = getCat("2025-03", "home").rolloverCents;

  assert.equal(store.updateTransactionCategory("tx-2025-01-04", "home"), true);
  assert.equal(getBal("credit"), beforeCredit, "reassignment does not alter account balance");
  assert.equal(getCat("2025-03", "dining").rolloverCents, beforeMarDiningRollover + 14500);
  assert.equal(getCat("2025-03", "home").rolloverCents, beforeMarHomeRollover - 14500);

  // Cannot reassign category on income/transfer
  assert.equal(store.updateTransactionCategory("tx-2025-01-01", "home"), false);
  assert.equal(store.updateTransactionCategory("tx-2025-01-06", "home"), false);

  // Deleting tx-2025-01-04 ($145.00 on credit in Jan home) restores credit balance and Mar home rollover
  assert.equal(store.deleteTransaction("tx-2025-01-04"), true);
  assert.equal(getBal("credit"), beforeCredit + 14500);
  assert.equal(getCat("2025-03", "home").rolloverCents, beforeMarHomeRollover);
  assert.equal(store.deleteTransaction("tx-2025-01-04"), false, "deleting missing tx returns false");

  // Reloading from storage preserves deletion
  const reloaded = createBudgetStore({ storage: mockStorage });
  assert.equal(
    reloaded.getState().transactions.some((t) => t.id === "tx-2025-01-04"),
    false
  );
});

test("filterTransactions filters by query (payee or notes), account (including transfer destination), category, and month, sorted newest first", () => {
  const store = createBudgetStore({ storage: null });
  const txs = store.getState().transactions;

  // Query by payee
  const byPayee = filterTransactions(txs, { query: "trader joe" });
  assert.equal(byPayee.length, 3);
  assert.equal(byPayee[0].date, "2025-03-07", "sorted newest first");
  assert.equal(byPayee[2].date, "2025-01-06");

  // Query by notes
  const byNotes = filterTransactions(txs, { query: "valentine" });
  assert.equal(byNotes.length, 1);
  assert.equal(byNotes[0].payee, "Osteria Luna");

  // Filter by account includes transfers into savings
  const savingsTxs = filterTransactions(txs, { accountId: "savings" });
  assert.equal(savingsTxs.length, 2);
  assert.ok(savingsTxs.every((t) => t.type === "transfer" && t.toAccountId === "savings"));

  // Combined month + category filter
  const febDining = filterTransactions(txs, { month: "2025-02", categoryId: "dining" });
  assert.equal(febDining.length, 2);

  // Non-matching query returns empty array
  const empty = filterTransactions(txs, { query: "nonexistent-merchant-xyz" });
  assert.deepEqual(empty, []);
});
