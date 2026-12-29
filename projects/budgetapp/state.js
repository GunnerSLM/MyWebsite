import { MONTH_LABELS, createSeedState } from "./seed.js";

export const STATE_STORAGE_KEY = "budgetapp-demo-state-v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function formatCents(cents, { signed = false } = {}) {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const remCents = abs % 100;
  const formattedDollars = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const formattedCents = remCents.toString().padStart(2, "0");
  const prefix = isNegative ? "-" : signed && safe > 0 ? "+" : "";
  return `${prefix}$${formattedDollars}.${formattedCents}`;
}

export function parseDollarsToCents(input) {
  if (typeof input !== "string" && typeof input !== "number") {
    return null;
  }
  const cleaned = String(input).trim().replace(/[$,\s]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  const dollars = Number.parseInt(wholePart, 10);
  const cents = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  if (!Number.isSafeInteger(dollars) || !Number.isSafeInteger(cents)) {
    return null;
  }
  return dollars * 100 + cents;
}

export function formatMonthLabel(month) {
  return MONTH_LABELS[month] ?? month;
}

function classifyStatus(spentCents, availableCents, remainingCents) {
  if (remainingCents < 0) {
    return "overspent";
  }
  if (availableCents === 0) {
    return spentCents > 0 ? "overspent" : "healthy";
  }
  if (spentCents * 100 >= availableCents * 80) {
    return "warning";
  }
  return "healthy";
}

function computeProgressPercent(spentCents, availableCents) {
  if (availableCents <= 0) {
    return spentCents > 0 ? 100 : 0;
  }
  const raw = Math.round((spentCents * 100) / availableCents);
  return Math.max(0, Math.min(100, raw));
}

export function computeBudgetRollovers(state) {
  const byMonth = {};
  const priorRemainingByCategory = new Map();

  for (const month of state.months) {
    const spentByCategory = new Map();
    for (const tx of state.transactions) {
      if (tx.type === "expense" && tx.month === month && tx.categoryId) {
        const prev = spentByCategory.get(tx.categoryId) ?? 0;
        spentByCategory.set(tx.categoryId, prev + Math.trunc(tx.amountCents));
      }
    }

    const monthLimits = state.limitsByMonth[month] ?? {};
    const categoryResults = new Map();

    for (const category of state.categories) {
      const limitCents = Math.trunc(monthLimits[category.id] ?? 0);
      const rolloverCents = priorRemainingByCategory.get(category.id) ?? 0;
      const availableCents = limitCents + rolloverCents;
      const spentCents = spentByCategory.get(category.id) ?? 0;
      const remainingCents = availableCents - spentCents;
      const status = classifyStatus(spentCents, availableCents, remainingCents);
      const progressPercent = computeProgressPercent(spentCents, availableCents);

      priorRemainingByCategory.set(category.id, remainingCents);
      categoryResults.set(category.id, {
        id: category.id,
        groupId: category.groupId,
        name: category.name,
        limitCents,
        rolloverCents,
        availableCents,
        spentCents,
        remainingCents,
        status,
        progressPercent,
      });
    }

    const groups = state.categoryGroups.map((group) => {
      const categories = state.categories
        .filter((cat) => cat.groupId === group.id)
        .map((cat) => categoryResults.get(cat.id));

      const totals = categories.reduce(
        (acc, cat) => ({
          limitCents: acc.limitCents + cat.limitCents,
          rolloverCents: acc.rolloverCents + cat.rolloverCents,
          availableCents: acc.availableCents + cat.availableCents,
          spentCents: acc.spentCents + cat.spentCents,
          remainingCents: acc.remainingCents + cat.remainingCents,
        }),
        {
          limitCents: 0,
          rolloverCents: 0,
          availableCents: 0,
          spentCents: 0,
          remainingCents: 0,
        }
      );

      return {
        id: group.id,
        name: group.name,
        categories,
        totals,
      };
    });

    const totals = groups.reduce(
      (acc, group) => ({
        limitCents: acc.limitCents + group.totals.limitCents,
        rolloverCents: acc.rolloverCents + group.totals.rolloverCents,
        availableCents: acc.availableCents + group.totals.availableCents,
        spentCents: acc.spentCents + group.totals.spentCents,
        remainingCents: acc.remainingCents + group.totals.remainingCents,
      }),
      {
        limitCents: 0,
        rolloverCents: 0,
        availableCents: 0,
        spentCents: 0,
        remainingCents: 0,
      }
    );

    byMonth[month] = {
      month,
      label: formatMonthLabel(month),
      groups,
      totals,
    };
  }

  return byMonth;
}

export function computeAccountBalances(state, throughMonth = null) {
  const balances = new Map();
  for (const account of state.accounts) {
    balances.set(account.id, Math.trunc(account.openingBalanceCents));
  }

  for (const tx of state.transactions) {
    if (throughMonth && tx.month > throughMonth) {
      continue;
    }
    const amount = Math.trunc(tx.amountCents);
    if (tx.type === "income") {
      balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) + amount);
    } else if (tx.type === "expense") {
      balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) - amount);
    } else if (tx.type === "transfer") {
      balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) - amount);
      if (tx.toAccountId) {
        balances.set(tx.toAccountId, (balances.get(tx.toAccountId) ?? 0) + amount);
      }
    }
  }

  return state.accounts.map((account) => ({
    ...account,
    balanceCents: balances.get(account.id) ?? 0,
  }));
}

export function filterTransactions(
  transactions,
  { query = "", accountId = "", categoryId = "", month = "" } = {}
) {
  const normalizedQuery = String(query ?? "").trim().toLowerCase();

  return transactions
    .map((tx, index) => ({ tx, index }))
    .filter(({ tx }) => {
      if (month && tx.month !== month) {
        return false;
      }
      if (accountId && tx.accountId !== accountId && tx.toAccountId !== accountId) {
        return false;
      }
      if (categoryId && tx.categoryId !== categoryId) {
        return false;
      }
      if (normalizedQuery) {
        const payee = String(tx.payee ?? "").toLowerCase();
        const notes = String(tx.notes ?? "").toLowerCase();
        if (!payee.includes(normalizedQuery) && !notes.includes(normalizedQuery)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      const dateCmp = String(b.tx.date).localeCompare(String(a.tx.date));
      if (dateCmp !== 0) {
        return dateCmp;
      }
      return b.index - a.index;
    })
    .map(({ tx }) => tx);
}

function resolveDefaultStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidPersistedState(candidate) {
  return (
    candidate &&
    typeof candidate === "object" &&
    candidate.version === 1 &&
    Array.isArray(candidate.months) &&
    candidate.months.length === 3 &&
    typeof candidate.activeMonth === "string" &&
    candidate.months.includes(candidate.activeMonth) &&
    Array.isArray(candidate.accounts) &&
    Array.isArray(candidate.categoryGroups) &&
    Array.isArray(candidate.categories) &&
    candidate.limitsByMonth &&
    typeof candidate.limitsByMonth === "object" &&
    Array.isArray(candidate.transactions)
  );
}

function loadInitialState(storage, storageKey) {
  if (storage) {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isValidPersistedState(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Fall back to fresh seeded state when storage is unavailable or corrupted
    }
  }
  return createSeedState();
}

export function createBudgetStore({
  storage = resolveDefaultStorage(),
  storageKey = STATE_STORAGE_KEY,
} = {}) {
  let state = loadInitialState(storage, storageKey);
  const listeners = new Set();

  const persist = () => {
    if (!storage) {
      return;
    }
    try {
      storage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Graceful in-memory fallback when storage quota or privacy mode blocks writes
    }
  };

  const notify = () => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  return {
    getState() {
      return clone(state);
    },

    getMonths() {
      return [...state.months];
    },

    getActiveMonth() {
      return state.activeMonth;
    },

    setActiveMonth(month) {
      if (!state.months.includes(month) || state.activeMonth === month) {
        return false;
      }
      state = {
        ...state,
        activeMonth: month,
      };
      persist();
      notify();
      return true;
    },

    getMonthBudget(month = state.activeMonth) {
      const all = computeBudgetRollovers(state);
      return all[month] ?? null;
    },

    getAccountBalances(throughMonth = null) {
      return computeAccountBalances(state, throughMonth);
    },

    setCategoryLimit(month, categoryId, limitCents) {
      if (
        !state.months.includes(month) ||
        !state.categories.some((cat) => cat.id === categoryId) ||
        !Number.isInteger(limitCents) ||
        limitCents < 0
      ) {
        return false;
      }
      state = {
        ...state,
        limitsByMonth: {
          ...state.limitsByMonth,
          [month]: {
            ...state.limitsByMonth[month],
            [categoryId]: limitCents,
          },
        },
      };
      persist();
      notify();
      return true;
    },

    addTransaction({
      date,
      type,
      accountId,
      toAccountId = null,
      categoryId = null,
      payee,
      notes = "",
      amountCents,
    } = {}) {
      if (!["expense", "income", "transfer"].includes(type)) {
        return null;
      }
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return null;
      }
      const month = date.slice(0, 7);
      if (!state.months.includes(month)) {
        return null;
      }
      const trimmedPayee = typeof payee === "string" ? payee.trim() : "";
      if (!trimmedPayee) {
        return null;
      }
      if (!Number.isInteger(amountCents) || amountCents <= 0) {
        return null;
      }
      const hasAccount = (id) => state.accounts.some((acc) => acc.id === id);
      if (!hasAccount(accountId)) {
        return null;
      }

      let normalizedToAccountId = null;
      let normalizedCategoryId = null;

      if (type === "expense") {
        if (!state.categories.some((cat) => cat.id === categoryId)) {
          return null;
        }
        normalizedCategoryId = categoryId;
      } else if (type === "transfer") {
        if (!hasAccount(toAccountId) || toAccountId === accountId) {
          return null;
        }
        normalizedToAccountId = toAccountId;
      }

      const tx = {
        id: `tx-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        date,
        month,
        type,
        accountId,
        toAccountId: normalizedToAccountId,
        categoryId: normalizedCategoryId,
        payee: trimmedPayee,
        notes: typeof notes === "string" ? notes.trim() : "",
        amountCents,
      };

      state = {
        ...state,
        transactions: [...state.transactions, tx],
      };
      persist();
      notify();
      return clone(tx);
    },

    updateTransactionCategory(transactionId, categoryId) {
      if (!state.categories.some((cat) => cat.id === categoryId)) {
        return false;
      }
      const index = state.transactions.findIndex((tx) => tx.id === transactionId);
      if (index === -1) {
        return false;
      }
      const existing = state.transactions[index];
      if (existing.type !== "expense" || existing.categoryId === categoryId) {
        return false;
      }
      const nextTransactions = state.transactions.slice();
      nextTransactions[index] = {
        ...existing,
        categoryId,
      };
      state = {
        ...state,
        transactions: nextTransactions,
      };
      persist();
      notify();
      return true;
    },

    deleteTransaction(transactionId) {
      const nextTransactions = state.transactions.filter((tx) => tx.id !== transactionId);
      if (nextTransactions.length === state.transactions.length) {
        return false;
      }
      state = {
        ...state,
        transactions: nextTransactions,
      };
      persist();
      notify();
      return true;
    },

    reset() {
      state = createSeedState();
      if (storage) {
        try {
          storage.removeItem(storageKey);
        } catch {
          // Graceful in-memory fallback
        }
      }
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
