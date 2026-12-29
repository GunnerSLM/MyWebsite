import test from "node:test";
import assert from "node:assert/strict";

import {
  createBudgetStore,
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
