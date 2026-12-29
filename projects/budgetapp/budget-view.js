import {
  formatCents,
  formatMonthLabel,
  parseDollarsToCents,
} from "./state.js";

const STATUS_LABELS = Object.freeze({
  sage: "On track",
  amber: "Nearing limit",
  terracotta: "Overspent",
});

function formatInputDollars(cents) {
  const safe = Math.max(0, Math.trunc(cents));
  const dollars = Math.floor(safe / 100);
  const rem = String(safe % 100).padStart(2, "0");
  return `${dollars}.${rem}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderBudgetHtml(store) {
  const months = store.getMonths();
  const activeMonth = store.getActiveMonth();
  const budget = store.getMonthBudget(activeMonth);

  const monthButtonsHtml = months
    .map((month) => {
      const isActive = month === activeMonth;
      return `<button
        type="button"
        class="budget-month-btn"
        data-month-btn="${escapeHtml(month)}"
        aria-pressed="${isActive ? "true" : "false"}"
      >${escapeHtml(formatMonthLabel(month))}</button>`;
    })
    .join("");

  const groupsHtml = budget.groups
    .map((group) => {
      const rowsHtml = group.categories
        .map((cat) => {
          const statusLabel = STATUS_LABELS[cat.status] ?? "On track";
          const rolloverClass =
            cat.rolloverCents > 0
              ? "budget-val-positive"
              : cat.rolloverCents < 0
                ? "budget-val-negative"
                : "budget-val-neutral";
          const remainingClass =
            cat.status === "terracotta"
              ? "budget-val-negative"
              : cat.status === "amber"
                ? "budget-val-warning"
                : "budget-val-positive";

          return `<article class="budget-category-row" data-category-row="${escapeHtml(cat.id)}">
            <div class="budget-category-main">
              <div class="budget-category-title-wrap">
                <h4 class="budget-category-name">${escapeHtml(cat.name)}</h4>
                <span
                  class="budget-status-badge budget-status-${cat.status}"
                  data-status-badge="${cat.status}"
                >${statusLabel}</span>
              </div>

              <div class="budget-metrics-grid">
                <label class="budget-metric budget-metric-limit">
                  <span class="budget-metric-label">Limit</span>
                  <span class="budget-limit-field">
                    <span class="budget-currency-prefix" aria-hidden="true">$</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      class="budget-limit-input tabular-nums"
                      data-limit-input="${escapeHtml(cat.id)}"
                      value="${formatInputDollars(cat.limitCents)}"
                      aria-label="Monthly limit for ${escapeHtml(cat.name)}"
                    >
                  </span>
                </label>

                <div class="budget-metric">
                  <span class="budget-metric-label">Rollover</span>
                  <span
                    class="budget-metric-value tabular-nums ${rolloverClass}"
                    data-category-rollover
                  >${escapeHtml(formatCents(cat.rolloverCents, { signed: true }))}</span>
                </div>

                <div class="budget-metric">
                  <span class="budget-metric-label">Spent</span>
                  <span
                    class="budget-metric-value tabular-nums"
                    data-category-spent
                  >${escapeHtml(formatCents(cat.spentCents))}</span>
                </div>

                <div class="budget-metric">
                  <span class="budget-metric-label">Remaining</span>
                  <span
                    class="budget-metric-value tabular-nums ${remainingClass}"
                    data-category-remaining
                  >${escapeHtml(formatCents(cat.remainingCents))}</span>
                </div>
              </div>
            </div>

            <div
              class="budget-progress-track"
              data-category-progress
              data-status="${cat.status}"
              role="progressbar"
              aria-label="${escapeHtml(cat.name)} budget progress"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow="${cat.progressPercent}"
            >
              <div
                class="budget-progress-fill budget-progress-fill-${cat.status}"
                style="width: ${cat.progressPercent}%"
              ></div>
            </div>
          </article>`;
        })
        .join("");

      return `<section class="budget-group" data-budget-group="${escapeHtml(group.id)}" aria-label="${escapeHtml(group.name)}">
        <header class="budget-group-header">
          <h3 class="budget-group-title">${escapeHtml(group.name)}</h3>
          <div class="budget-group-totals tabular-nums">
            <span>Limit <strong data-group-limit>${escapeHtml(formatCents(group.totals.limitCents))}</strong></span>
            <span>Spent <strong data-group-spent>${escapeHtml(formatCents(group.totals.spentCents))}</strong></span>
            <span>Remaining <strong data-group-remaining>${escapeHtml(formatCents(group.totals.remainingCents))}</strong></span>
          </div>
        </header>
        <div class="budget-group-rows">${rowsHtml}</div>
      </section>`;
    })
    .join("");

  return `
    <div class="budget-header-row">
      <div class="budget-header-copy">
        <h2 class="demo-panel-heading">Monthly Budget</h2>
        <p class="budget-subtitle">
          Edit any monthly limit inline to recalculate remaining totals and downstream month rollovers.
        </p>
      </div>
      <div class="budget-month-switcher" role="group" aria-label="Select budget month" data-month-switcher>
        ${monthButtonsHtml}
      </div>
    </div>

    <div class="budget-summary-grid" data-budget-summary>
      <div class="budget-summary-card">
        <span class="budget-summary-label">Monthly Limit</span>
        <strong class="budget-summary-value tabular-nums" data-summary-limit>${escapeHtml(formatCents(budget.totals.limitCents))}</strong>
      </div>
      <div class="budget-summary-card">
        <span class="budget-summary-label">Rollover Carryover</span>
        <strong class="budget-summary-value tabular-nums" data-summary-rollover>${escapeHtml(formatCents(budget.totals.rolloverCents, { signed: true }))}</strong>
      </div>
      <div class="budget-summary-card">
        <span class="budget-summary-label">Total Spent</span>
        <strong class="budget-summary-value tabular-nums" data-summary-spent>${escapeHtml(formatCents(budget.totals.spentCents))}</strong>
      </div>
      <div class="budget-summary-card">
        <span class="budget-summary-label">Remaining</span>
        <strong class="budget-summary-value tabular-nums" data-summary-remaining>${escapeHtml(formatCents(budget.totals.remainingCents))}</strong>
      </div>
    </div>

    <div class="budget-groups-list">${groupsHtml}</div>
  `;
}

export function mountBudgetView(panel, store) {
  if (!panel) {
    return { destroy() {} };
  }

  let pendingFocusCategoryId = null;

  const render = () => {
    panel.innerHTML = renderBudgetHtml(store);
    if (pendingFocusCategoryId) {
      const input = panel.querySelector(`[data-limit-input="${pendingFocusCategoryId}"]`);
      pendingFocusCategoryId = null;
      if (input) {
        input.focus();
      }
    }
  };

  const commitLimitInput = (input, { restoreFocus = false } = {}) => {
    const categoryId = input.getAttribute("data-limit-input");
    if (!categoryId) {
      return;
    }
    const parsedCents = parseDollarsToCents(input.value);
    const activeMonth = store.getActiveMonth();
    const currentCat = store
      .getMonthBudget(activeMonth)
      ?.groups.flatMap((g) => g.categories)
      .find((c) => c.id === categoryId);

    if (parsedCents === null) {
      if (currentCat) {
        input.value = formatInputDollars(currentCat.limitCents);
      }
      return;
    }

    if (currentCat && parsedCents === currentCat.limitCents) {
      input.value = formatInputDollars(currentCat.limitCents);
      return;
    }

    if (restoreFocus) {
      pendingFocusCategoryId = categoryId;
    }
    store.setCategoryLimit(activeMonth, categoryId, parsedCents);
  };

  const onClick = (event) => {
    const monthBtn = event.target.closest("[data-month-btn]");
    if (monthBtn && panel.contains(monthBtn)) {
      const month = monthBtn.getAttribute("data-month-btn");
      if (month) {
        store.setActiveMonth(month);
      }
    }
  };

  const onChange = (event) => {
    const input = event.target.closest("[data-limit-input]");
    if (input && panel.contains(input)) {
      commitLimitInput(input);
    }
  };

  const onKeyDown = (event) => {
    const input = event.target.closest("[data-limit-input]");
    if (!input || !panel.contains(input)) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      commitLimitInput(input, { restoreFocus: true });
    } else if (event.key === "Escape") {
      const categoryId = input.getAttribute("data-limit-input");
      const currentCat = store
        .getMonthBudget(store.getActiveMonth())
        ?.groups.flatMap((g) => g.categories)
        .find((c) => c.id === categoryId);
      if (currentCat) {
        input.value = formatInputDollars(currentCat.limitCents);
      }
      input.blur();
    }
  };

  panel.addEventListener("click", onClick);
  panel.addEventListener("change", onChange);
  panel.addEventListener("keydown", onKeyDown);

  const unsubscribe = store.subscribe(render);
  render();

  return {
    destroy() {
      unsubscribe();
      panel.removeEventListener("click", onClick);
      panel.removeEventListener("change", onChange);
      panel.removeEventListener("keydown", onKeyDown);
    },
  };
}
