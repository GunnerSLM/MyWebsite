import {
  formatCents,
  parseDollarsToCents,
} from "./state.js";
import {
  bindMonthSwitcherClick,
  escapeHtml,
  getStatusPresentation,
  renderMonthSwitcherHtml,
} from "./view-utils.js";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function formatInputDollars(cents) {
  const safe = Math.max(0, Math.trunc(cents));
  const dollars = Math.floor(safe / 100);
  const rem = String(safe % 100).padStart(2, "0");
  return `${dollars}.${rem}`;
}

function getVisibleFocusables(root) {
  return [...root.querySelectorAll(FOCUSABLE_SELECTOR)].filter((el) => !el.closest("[hidden]"));
}

function describePanelFocusTarget(el) {
  if (!el || el.nodeType !== 1) {
    return null;
  }
  const limitCategory = el.getAttribute("data-limit-input");
  if (limitCategory) {
    return `[data-limit-input="${limitCategory}"]`;
  }
  const month = el.getAttribute("data-month-btn");
  if (month) {
    return `[data-month-btn="${month}"]`;
  }
  return null;
}

function renderBudgetHtml(store) {
  const months = store.getMonths();
  const activeMonth = store.getActiveMonth();
  const budget = store.getMonthBudget(activeMonth);

  const monthSwitcherHtml = renderMonthSwitcherHtml({
    months,
    activeMonth,
    ariaLabel: "Select budget month",
    switcherAttr: "data-month-switcher",
    buttonAttr: "data-month-btn",
  });

  const groupsHtml = budget.groups
    .map((group) => {
      const rowsHtml = group.categories
        .map((cat) => {
          const { tone, label: statusLabel } = getStatusPresentation(cat.status);
          const rolloverClass =
            cat.rolloverCents > 0
              ? "budget-val-positive"
              : cat.rolloverCents < 0
                ? "budget-val-negative"
                : "budget-val-neutral";
          const remainingClass =
            cat.status === "overspent"
              ? "budget-val-negative"
              : cat.status === "warning"
                ? "budget-val-warning"
                : "budget-val-positive";

          return `<article class="budget-category-row" data-category-row="${escapeHtml(cat.id)}">
            <div class="budget-category-main">
              <div class="budget-category-title-wrap">
                <h4 class="budget-category-name">${escapeHtml(cat.name)}</h4>
                <span
                  class="budget-status-badge budget-status-${tone}"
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
                class="budget-progress-fill budget-progress-fill-${tone}"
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
      ${monthSwitcherHtml}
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

  let pendingFocus = null;

  const render = () => {
    let targetFocus = pendingFocus;
    pendingFocus = null;

    if (!targetFocus && document.activeElement && panel.contains(document.activeElement)) {
      const selector = describePanelFocusTarget(document.activeElement);
      if (selector) {
        targetFocus = { selector };
      }
    }

    panel.innerHTML = renderBudgetHtml(store);

    if (targetFocus?.selector) {
      const nextEl = panel.querySelector(targetFocus.selector);
      nextEl?.focus();
    } else if (targetFocus?.element && document.contains(targetFocus.element)) {
      targetFocus.element.focus();
    }
  };

  const commitLimitInput = (input, { nextFocus = null } = {}) => {
    const categoryId = input.getAttribute("data-limit-input");
    if (!categoryId) {
      return false;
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
      return false;
    }

    if (currentCat && parsedCents === currentCat.limitCents) {
      input.value = formatInputDollars(currentCat.limitCents);
      return false;
    }

    if (nextFocus) {
      pendingFocus = nextFocus;
    }
    return store.setCategoryLimit(activeMonth, categoryId, parsedCents);
  };

  const resolveTabTarget = (input, shiftKey) => {
    const delta = shiftKey ? -1 : 1;
    const panelFocusables = getVisibleFocusables(panel);
    const panelIndex = panelFocusables.indexOf(input);
    const nextPanelEl = panelIndex >= 0 ? panelFocusables[panelIndex + delta] : null;
    if (nextPanelEl) {
      const selector = describePanelFocusTarget(nextPanelEl);
      if (selector) {
        return { selector };
      }
    }
    const docFocusables = getVisibleFocusables(document);
    const docIndex = docFocusables.indexOf(input);
    const nextDocEl = docIndex >= 0 ? docFocusables[docIndex + delta] : null;
    if (nextDocEl && !panel.contains(nextDocEl)) {
      return { element: nextDocEl };
    }
    return null;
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
      const categoryId = input.getAttribute("data-limit-input");
      commitLimitInput(input, {
        nextFocus: categoryId ? { selector: `[data-limit-input="${categoryId}"]` } : null,
      });
    } else if (event.key === "Tab") {
      const nextFocus = resolveTabTarget(input, event.shiftKey);
      const changed = commitLimitInput(input, { nextFocus });
      if (changed && nextFocus) {
        event.preventDefault();
      }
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

  const unbindMonthClicks = bindMonthSwitcherClick(panel, store, "data-month-btn");
  panel.addEventListener("change", onChange);
  panel.addEventListener("keydown", onKeyDown);

  const unsubscribe = store.subscribe(render);
  render();

  return {
    destroy() {
      unsubscribe();
      unbindMonthClicks();
      panel.removeEventListener("change", onChange);
      panel.removeEventListener("keydown", onKeyDown);
    },
  };
}
