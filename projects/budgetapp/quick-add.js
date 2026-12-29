import { parseDollarsToCents } from "./state.js";

const TYPE_SUBMIT_LABELS = Object.freeze({
  expense: "Add Expense",
  income: "Add Income",
  transfer: "Add Transfer",
});

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) {
    return false;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  return Boolean(el.closest('[contenteditable="true"], [contenteditable=""]'));
}

function hasOpenOverlay(root) {
  const dialogs = [...root.querySelectorAll('[role="dialog"], dialog[open]')];
  return dialogs.some((el) => !el.closest("[hidden]"));
}

function renderDialogHtml(state) {
  const accountOptions = state.accounts
    .map((acc) => `<option value="${escapeHtml(acc.id)}">${escapeHtml(acc.name)}</option>`)
    .join("");

  const categoryOptions = state.categories
    .map((cat) => `<option value="${escapeHtml(cat.id)}">${escapeHtml(cat.name)}</option>`)
    .join("");

  const firstMonth = state.months[0];
  const lastMonth = state.months[state.months.length - 1];

  return `
    <div
      class="quick-add-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-title"
      data-quick-add-dialog
      tabindex="-1"
    >
      <header class="quick-add-header">
        <div>
          <h2 id="quick-add-title" class="quick-add-title">Quick-Add Transaction</h2>
          <p class="quick-add-subtitle">Record an expense, income, or transfer across your accounts.</p>
        </div>
        <button
          type="button"
          class="quick-add-close-btn"
          data-quick-add-close
          aria-label="Close Quick-Add dialog"
        >&times;</button>
      </header>

      <form class="quick-add-form" data-quick-add-form novalidate>
        <div class="quick-add-type-group" role="group" aria-label="Transaction type">
          <button type="button" class="quick-add-type-btn" data-qa-type="expense" aria-pressed="true">Expense</button>
          <button type="button" class="quick-add-type-btn" data-qa-type="income" aria-pressed="false">Income</button>
          <button type="button" class="quick-add-type-btn" data-qa-type="transfer" aria-pressed="false">Transfer</button>
        </div>

        <div class="quick-add-grid">
          <label class="quick-add-field">
            <span class="quick-add-label">Date</span>
            <input
              type="date"
              class="quick-add-input tabular-nums"
              name="date"
              data-qa-date
              min="${escapeHtml(firstMonth)}-01"
              max="${escapeHtml(lastMonth)}-31"
              required
            >
          </label>

          <label class="quick-add-field">
            <span class="quick-add-label">Amount ($)</span>
            <input
              type="text"
              inputmode="decimal"
              class="quick-add-input tabular-nums"
              name="amount"
              data-qa-amount
              placeholder="0.00"
              required
            >
          </label>
        </div>

        <label class="quick-add-field">
          <span class="quick-add-label">Payee / Description</span>
          <input
            type="text"
            class="quick-add-input"
            name="payee"
            data-qa-payee
            placeholder="e.g., Trader Joe's"
            required
          >
        </label>

        <div class="quick-add-grid">
          <label class="quick-add-field">
            <span class="quick-add-label" data-qa-account-label>Account</span>
            <select class="quick-add-select" name="accountId" data-qa-account>
              ${accountOptions}
            </select>
          </label>

          <label class="quick-add-field" data-qa-category-field>
            <span class="quick-add-label">Category</span>
            <select class="quick-add-select" name="categoryId" data-qa-category>
              ${categoryOptions}
            </select>
          </label>

          <label class="quick-add-field" data-qa-to-account-field hidden>
            <span class="quick-add-label">To Account</span>
            <select class="quick-add-select" name="toAccountId" data-qa-to-account>
              ${accountOptions}
            </select>
          </label>
        </div>

        <label class="quick-add-field">
          <span class="quick-add-label">Notes (optional)</span>
          <input
            type="text"
            class="quick-add-input"
            name="notes"
            data-qa-notes
            placeholder="Add context for search..."
          >
        </label>

        <p class="quick-add-error" data-qa-error role="alert" hidden></p>

        <div class="quick-add-actions">
          <button type="button" class="quick-add-cancel-btn" data-quick-add-close>Cancel</button>
          <button type="submit" class="demo-primary-btn" data-qa-submit>Add Expense</button>
        </div>
      </form>
    </div>
  `;
}

export function mountQuickAdd(root, store, { onStatus } = {}) {
  const workspace = root.querySelector(".demo-workspace");
  if (!workspace) {
    return { open() {}, close() {}, destroy() {} };
  }

  const backdrop = document.createElement("div");
  backdrop.className = "quick-add-backdrop";
  backdrop.setAttribute("data-quick-add-backdrop", "");
  backdrop.hidden = true;
  backdrop.innerHTML = renderDialogHtml(store.getState());
  workspace.appendChild(backdrop);

  const dialog = backdrop.querySelector("[data-quick-add-dialog]");
  const form = backdrop.querySelector("[data-quick-add-form]");
  const typeButtons = [...backdrop.querySelectorAll("[data-qa-type]")];
  const dateInput = backdrop.querySelector("[data-qa-date]");
  const amountInput = backdrop.querySelector("[data-qa-amount]");
  const payeeInput = backdrop.querySelector("[data-qa-payee]");
  const accountSelect = backdrop.querySelector("[data-qa-account]");
  const accountLabel = backdrop.querySelector("[data-qa-account-label]");
  const categoryField = backdrop.querySelector("[data-qa-category-field]");
  const categorySelect = backdrop.querySelector("[data-qa-category]");
  const toAccountField = backdrop.querySelector("[data-qa-to-account-field]");
  const toAccountSelect = backdrop.querySelector("[data-qa-to-account]");
  const notesInput = backdrop.querySelector("[data-qa-notes]");
  const errorEl = backdrop.querySelector("[data-qa-error]");
  const submitBtn = backdrop.querySelector("[data-qa-submit]");

  let currentType = "expense";
  let lastFocused = null;

  const setError = (message) => {
    if (!errorEl) return;
    if (message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
  };

  const syncTransferDestination = () => {
    if (!accountSelect || !toAccountSelect) return;
    if (toAccountSelect.value === accountSelect.value) {
      const other = [...toAccountSelect.options].find((opt) => opt.value !== accountSelect.value);
      if (other) {
        toAccountSelect.value = other.value;
      }
    }
  };

  const setType = (nextType) => {
    if (!["expense", "income", "transfer"].includes(nextType)) {
      return;
    }
    currentType = nextType;
    for (const btn of typeButtons) {
      const active = btn.getAttribute("data-qa-type") === currentType;
      btn.setAttribute("aria-pressed", String(active));
    }
    if (accountLabel) {
      accountLabel.textContent = currentType === "transfer" ? "From Account" : "Account";
    }
    if (categoryField) {
      categoryField.hidden = currentType !== "expense";
    }
    if (toAccountField) {
      toAccountField.hidden = currentType !== "transfer";
    }
    if (currentType === "transfer") {
      syncTransferDestination();
    }
    if (submitBtn) {
      submitBtn.textContent = TYPE_SUBMIT_LABELS[currentType];
    }
    setError("");
  };

  const resetFormFields = () => {
    const activeMonth = store.getActiveMonth();
    if (dateInput) dateInput.value = `${activeMonth}-26`;
    if (amountInput) amountInput.value = "";
    if (payeeInput) payeeInput.value = "";
    if (notesInput) notesInput.value = "";
    if (accountSelect) accountSelect.value = "credit";
    if (categorySelect) categorySelect.value = "groceries";
    if (toAccountSelect) toAccountSelect.value = "savings";
    setType("expense");
    setError("");
  };

  const isOpen = () => !backdrop.hidden;

  const open = () => {
    if (isOpen()) {
      return;
    }
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    resetFormFields();
    backdrop.hidden = false;
    payeeInput?.focus();
  };

  const close = () => {
    if (!isOpen()) {
      return;
    }
    backdrop.hidden = true;
    setError("");
    if (lastFocused && document.contains(lastFocused)) {
      lastFocused.focus();
    }
    lastFocused = null;
  };

  const onRootClick = (event) => {
    const trigger = event.target.closest("[data-open-quick-add]");
    if (trigger && root.contains(trigger)) {
      event.preventDefault();
      open();
    }
  };

  const onBackdropClick = (event) => {
    if (event.target === backdrop) {
      close();
      return;
    }
    const closeBtn = event.target.closest("[data-quick-add-close]");
    if (closeBtn && backdrop.contains(closeBtn)) {
      event.preventDefault();
      close();
      return;
    }
    const typeBtn = event.target.closest("[data-qa-type]");
    if (typeBtn && backdrop.contains(typeBtn)) {
      event.preventDefault();
      setType(typeBtn.getAttribute("data-qa-type"));
    }
  };

  const onAccountChange = () => {
    if (currentType === "transfer") {
      syncTransferDestination();
    }
  };

  const onFormSubmit = (event) => {
    event.preventDefault();
    const date = dateInput?.value ?? "";
    const payee = (payeeInput?.value ?? "").trim();
    const amountCents = parseDollarsToCents(amountInput?.value ?? "");
    const accountId = accountSelect?.value ?? "";
    const categoryId = currentType === "expense" ? categorySelect?.value ?? null : null;
    const toAccountId = currentType === "transfer" ? toAccountSelect?.value ?? null : null;
    const notes = notesInput?.value ?? "";

    if (!payee) {
      setError("Please enter a payee or description.");
      payeeInput?.focus();
      return;
    }
    if (amountCents === null || amountCents <= 0) {
      setError("Please enter a valid positive dollar amount (e.g., 42.50).");
      amountInput?.focus();
      return;
    }
    if (currentType === "transfer" && toAccountId === accountId) {
      setError("Please choose two different accounts for a transfer.");
      toAccountSelect?.focus();
      return;
    }

    const created = store.addTransaction({
      date,
      type: currentType,
      accountId,
      toAccountId,
      categoryId,
      payee,
      notes,
      amountCents,
    });

    if (!created) {
      setError("Please choose a date within January–March 2025.");
      dateInput?.focus();
      return;
    }

    close();
    onStatus?.(`Added ${currentType}: ${created.payee}.`);
  };

  const onKeyDown = (event) => {
    if (isOpen()) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === "Tab" && dialog) {
        const focusables = [
          ...dialog.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          ),
        ].filter((el) => !el.closest("[hidden]"));
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }
      return;
    }

    if (
      event.key.toLowerCase() === "n" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        return;
      }
      if (hasOpenOverlay(root)) {
        return;
      }
      event.preventDefault();
      open();
    }
  };

  root.addEventListener("click", onRootClick);
  root.addEventListener("keydown", onKeyDown);
  backdrop.addEventListener("click", onBackdropClick);
  accountSelect?.addEventListener("change", onAccountChange);
  form?.addEventListener("submit", onFormSubmit);

  return {
    open,
    close,
    destroy() {
      root.removeEventListener("click", onRootClick);
      root.removeEventListener("keydown", onKeyDown);
      backdrop.removeEventListener("click", onBackdropClick);
      accountSelect?.removeEventListener("change", onAccountChange);
      form?.removeEventListener("submit", onFormSubmit);
      backdrop.remove();
    },
  };
}
