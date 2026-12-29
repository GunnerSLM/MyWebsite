import {
  filterTransactions,
  formatCents,
  formatMonthLabel,
} from "./state.js";

const ACCOUNT_TYPE_LABELS = Object.freeze({
  checking: "Checking",
  savings: "Savings",
  credit: "Credit Card",
});

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderBalancesHtml(accounts) {
  return accounts
    .map((account) => {
      const typeLabel = ACCOUNT_TYPE_LABELS[account.type] ?? account.type;
      const balanceClass =
        account.balanceCents < 0 ? "tx-balance-negative" : "tx-balance-positive";

      return `<article class="tx-balance-card" data-account-card="${escapeHtml(account.id)}">
        <div class="tx-balance-meta">
          <span class="tx-balance-name">${escapeHtml(account.name)}</span>
          <span class="tx-balance-type">${escapeHtml(typeLabel)}</span>
        </div>
        <strong
          class="tx-balance-amount tabular-nums ${balanceClass}"
          data-account-balance="${escapeHtml(account.id)}"
        >${escapeHtml(formatCents(account.balanceCents))}</strong>
      </article>`;
    })
    .join("");
}

function renderLedgerHtml(state, filteredTransactions, hasActiveFilters) {
  if (filteredTransactions.length === 0) {
    return `<div class="tx-empty-state" data-tx-empty role="status">
      <p class="tx-empty-title">No transactions match your current search or filters.</p>
      <p class="tx-empty-copy">Try adjusting your search terms or clearing the active filters.</p>
      ${
        hasActiveFilters
          ? `<button type="button" class="tx-clear-btn" data-tx-clear-filters>Clear filters</button>`
          : ""
      }
    </div>`;
  }

  const accountsById = new Map(state.accounts.map((acc) => [acc.id, acc.name]));

  const rowsHtml = filteredTransactions
    .map((tx) => {
      const fromAccount = accountsById.get(tx.accountId) ?? tx.accountId;
      const accountLabel =
        tx.type === "transfer" && tx.toAccountId
          ? `${fromAccount} → ${accountsById.get(tx.toAccountId) ?? tx.toAccountId}`
          : fromAccount;

      let categoryCellHtml = "";
      if (tx.type === "expense") {
        const optionsHtml = state.categories
          .map(
            (cat) =>
              `<option value="${escapeHtml(cat.id)}"${
                cat.id === tx.categoryId ? " selected" : ""
              }>${escapeHtml(cat.name)}</option>`
          )
          .join("");
        categoryCellHtml = `<select
          class="tx-category-select"
          data-tx-category-select="${escapeHtml(tx.id)}"
          aria-label="Category for ${escapeHtml(tx.payee)}"
        >${optionsHtml}</select>`;
      } else if (tx.type === "income") {
        categoryCellHtml = `<span class="tx-type-badge tx-type-income">Income</span>`;
      } else {
        categoryCellHtml = `<span class="tx-type-badge tx-type-transfer">Transfer</span>`;
      }

      let amountText = formatCents(tx.amountCents);
      let amountClass = "tx-amount-transfer";
      if (tx.type === "expense") {
        amountText = formatCents(-tx.amountCents);
        amountClass = "tx-amount-expense";
      } else if (tx.type === "income") {
        amountText = formatCents(tx.amountCents, { signed: true });
        amountClass = "tx-amount-income";
      }

      const notesHtml = tx.notes
        ? `<span class="tx-notes" data-tx-notes>${escapeHtml(tx.notes)}</span>`
        : "";

      return `<article class="tx-row" data-tx-row="${escapeHtml(tx.id)}" data-tx-type="${escapeHtml(tx.type)}">
        <div class="tx-row-primary">
          <time class="tx-date tabular-nums" datetime="${escapeHtml(tx.date)}">${escapeHtml(tx.date)}</time>
          <div class="tx-payee-wrap">
            <span class="tx-payee" data-tx-payee>${escapeHtml(tx.payee)}</span>
            ${notesHtml}
            <span class="tx-account">${escapeHtml(accountLabel)}</span>
          </div>
        </div>

        <div class="tx-row-controls">
          <div class="tx-category-wrap">${categoryCellHtml}</div>
          <span class="tx-amount tabular-nums ${amountClass}" data-tx-amount>${escapeHtml(amountText)}</span>
          <button
            type="button"
            class="tx-delete-btn"
            data-tx-delete="${escapeHtml(tx.id)}"
            aria-label="Delete ${escapeHtml(tx.payee)}"
          >Delete</button>
        </div>
      </article>`;
    })
    .join("");

  return `<div class="tx-rows-list">${rowsHtml}</div>`;
}

function renderShellHtml(state) {
  const monthOptions = state.months
    .map(
      (month) =>
        `<option value="${escapeHtml(month)}">${escapeHtml(formatMonthLabel(month))}</option>`
    )
    .join("");

  const accountOptions = state.accounts
    .map((acc) => `<option value="${escapeHtml(acc.id)}">${escapeHtml(acc.name)}</option>`)
    .join("");

  const categoryOptions = state.categories
    .map((cat) => `<option value="${escapeHtml(cat.id)}">${escapeHtml(cat.name)}</option>`)
    .join("");

  return `
    <div class="tx-header-row">
      <div class="tx-header-copy">
        <h2 class="demo-panel-heading">Transactions Ledger</h2>
        <p class="tx-subtitle">
          Live account balances alongside searchable expenses, income, and transfers.
        </p>
      </div>
      <button type="button" class="demo-primary-btn" data-open-quick-add>
        <span>+ Quick-Add</span>
        <kbd class="demo-kbd" aria-hidden="true">N</kbd>
      </button>
    </div>

    <section class="tx-balances-grid" aria-label="Account balances" data-account-balances></section>

    <div class="tx-filters-bar" data-tx-filters>
      <label class="tx-filter-field tx-filter-search-field">
        <span class="tx-filter-label">Search</span>
        <input
          type="search"
          class="tx-filter-input"
          data-tx-search
          placeholder="Search payee or notes…"
          aria-label="Search transactions by payee or notes"
        >
      </label>

      <label class="tx-filter-field">
        <span class="tx-filter-label">Month</span>
        <select class="tx-filter-select" data-tx-filter-month aria-label="Filter by month">
          <option value="">All months</option>
          ${monthOptions}
        </select>
      </label>

      <label class="tx-filter-field">
        <span class="tx-filter-label">Account</span>
        <select class="tx-filter-select" data-tx-filter-account aria-label="Filter by account">
          <option value="">All accounts</option>
          ${accountOptions}
        </select>
      </label>

      <label class="tx-filter-field">
        <span class="tx-filter-label">Category</span>
        <select class="tx-filter-select" data-tx-filter-category aria-label="Filter by category">
          <option value="">All categories</option>
          ${categoryOptions}
        </select>
      </label>
    </div>

    <div class="tx-meta-row">
      <p class="tx-count tabular-nums" data-tx-count></p>
    </div>

    <div class="tx-ledger" data-tx-list></div>
  `;
}

export function mountTransactionsView(panel, store, { onStatus } = {}) {
  if (!panel) {
    return { destroy() {} };
  }

  const filters = {
    query: "",
    month: "",
    accountId: "",
    categoryId: "",
  };

  panel.innerHTML = renderShellHtml(store.getState());

  const balancesContainer = panel.querySelector("[data-account-balances]");
  const listContainer = panel.querySelector("[data-tx-list]");
  const countEl = panel.querySelector("[data-tx-count]");
  const searchInput = panel.querySelector("[data-tx-search]");
  const monthSelect = panel.querySelector("[data-tx-filter-month]");
  const accountSelect = panel.querySelector("[data-tx-filter-account]");
  const categorySelect = panel.querySelector("[data-tx-filter-category]");

  const hasActiveFilters = () =>
    Boolean(filters.query.trim() || filters.month || filters.accountId || filters.categoryId);

  const renderLedger = () => {
    const state = store.getState();
    const filtered = filterTransactions(state.transactions, filters);
    if (countEl) {
      const total = state.transactions.length;
      countEl.textContent =
        filtered.length === total
          ? `Showing ${total} transactions`
          : `Showing ${filtered.length} of ${total} transactions`;
    }
    if (listContainer) {
      listContainer.innerHTML = renderLedgerHtml(state, filtered, hasActiveFilters());
    }
  };

  const renderAll = () => {
    if (balancesContainer) {
      balancesContainer.innerHTML = renderBalancesHtml(store.getAccountBalances());
    }
    renderLedger();
  };

  const clearFilters = () => {
    filters.query = "";
    filters.month = "";
    filters.accountId = "";
    filters.categoryId = "";
    if (searchInput) searchInput.value = "";
    if (monthSelect) monthSelect.value = "";
    if (accountSelect) accountSelect.value = "";
    if (categorySelect) categorySelect.value = "";
    renderLedger();
  };

  const onInput = (event) => {
    if (event.target === searchInput) {
      filters.query = searchInput.value;
      renderLedger();
    }
  };

  const onChange = (event) => {
    const target = event.target;
    if (target === monthSelect) {
      filters.month = monthSelect.value;
      renderLedger();
      return;
    }
    if (target === accountSelect) {
      filters.accountId = accountSelect.value;
      renderLedger();
      return;
    }
    if (target === categorySelect) {
      filters.categoryId = categorySelect.value;
      renderLedger();
      return;
    }
    const categoryControl = target.closest("[data-tx-category-select]");
    if (categoryControl && panel.contains(categoryControl)) {
      const txId = categoryControl.getAttribute("data-tx-category-select");
      const nextCat = categoryControl.value;
      if (txId && store.updateTransactionCategory(txId, nextCat)) {
        onStatus?.("Transaction category updated.");
      }
    }
  };

  const onClick = (event) => {
    const clearBtn = event.target.closest("[data-tx-clear-filters]");
    if (clearBtn && panel.contains(clearBtn)) {
      clearFilters();
      return;
    }

    const deleteBtn = event.target.closest("[data-tx-delete]");
    if (deleteBtn && panel.contains(deleteBtn)) {
      const txId = deleteBtn.getAttribute("data-tx-delete");
      if (txId && store.deleteTransaction(txId)) {
        onStatus?.("Transaction deleted.");
      }
    }
  };

  panel.addEventListener("input", onInput);
  panel.addEventListener("change", onChange);
  panel.addEventListener("click", onClick);

  const unsubscribe = store.subscribe(renderAll);
  renderAll();

  return {
    destroy() {
      unsubscribe();
      panel.removeEventListener("input", onInput);
      panel.removeEventListener("change", onChange);
      panel.removeEventListener("click", onClick);
    },
  };
}
