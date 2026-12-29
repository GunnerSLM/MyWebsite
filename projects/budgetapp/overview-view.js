import { formatCents, formatMonthLabel } from "./state.js";

const STATUS_LABELS = Object.freeze({
  sage: "On track",
  amber: "Nearing limit",
  terracotta: "Overspent",
});

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function computeOverviewSnapshot(store) {
  const state = store.getState();
  const activeMonth = store.getActiveMonth();
  const budget = store.getMonthBudget(activeMonth);
  const accounts = store.getAccountBalances();

  const netBalanceCents = accounts.reduce((sum, account) => sum + account.balanceCents, 0);
  const monthlyIncomeCents = state.transactions
    .filter((tx) => tx.type === "income" && tx.month === activeMonth)
    .reduce((sum, tx) => sum + Math.trunc(tx.amountCents), 0);
  const monthlySpentCents = budget ? budget.totals.spentCents : 0;
  const totalBudgetedCents = budget ? budget.totals.limitCents : 0;
  const remainingToBudgetCents = monthlyIncomeCents - totalBudgetedCents;

  const categories = budget
    ? budget.groups
        .flatMap((group) => group.categories)
        .sort((a, b) => b.spentCents - a.spentCents || a.name.localeCompare(b.name))
        .map((cat) => {
          const sharePercent =
            monthlySpentCents > 0 ? (cat.spentCents * 100) / monthlySpentCents : 0;
          return {
            ...cat,
            sharePercent,
            shareLabel: `${sharePercent.toFixed(1)}%`,
          };
        })
    : [];

  const statusTotals = { sage: 0, amber: 0, terracotta: 0 };
  for (const cat of categories) {
    if (cat.status in statusTotals) {
      statusTotals[cat.status] += cat.spentCents;
    }
  }

  const statusSegments = ["sage", "amber", "terracotta"].map((status) => {
    const cents = statusTotals[status];
    const percent = monthlySpentCents > 0 ? (cents * 100) / monthlySpentCents : 0;
    return {
      status,
      label: STATUS_LABELS[status],
      cents,
      percent,
    };
  });

  return {
    months: store.getMonths(),
    activeMonth,
    netBalanceCents,
    monthlyIncomeCents,
    monthlySpentCents,
    remainingToBudgetCents,
    accountCount: accounts.length,
    totalBudgetedCents,
    categories,
    statusSegments,
  };
}

function renderOverviewHtml(store) {
  const snapshot = computeOverviewSnapshot(store);

  const monthButtonsHtml = snapshot.months
    .map((month) => {
      const isActive = month === snapshot.activeMonth;
      return `<button
        type="button"
        class="budget-month-btn"
        data-overview-month-btn="${escapeHtml(month)}"
        aria-pressed="${isActive ? "true" : "false"}"
      >${escapeHtml(formatMonthLabel(month))}</button>`;
    })
    .join("");

  const netBalanceTone =
    snapshot.netBalanceCents < 0 ? "budget-val-negative" : "budget-val-positive";
  const remainingTone =
    snapshot.remainingToBudgetCents < 0
      ? "budget-val-negative"
      : snapshot.remainingToBudgetCents === 0
        ? "budget-val-neutral"
        : "budget-val-positive";

  const segmentsHtml = snapshot.statusSegments
    .filter((seg) => seg.cents > 0)
    .map(
      (seg) => `<div
        class="overview-segmented-slice budget-progress-fill-${seg.status}"
        data-breakdown-segment="${seg.status}"
        style="width: ${seg.percent.toFixed(2)}%"
      ></div>`
    )
    .join("");

  const legendHtml = snapshot.statusSegments
    .map(
      (seg) => `<span class="overview-legend-item">
        <span class="overview-legend-dot budget-progress-fill-${seg.status}" aria-hidden="true"></span>
        <span>${escapeHtml(seg.label)}</span>
        <strong class="tabular-nums">${escapeHtml(formatCents(seg.cents))}</strong>
      </span>`
    )
    .join("");

  const breakdownRowsHtml = snapshot.categories
    .map((cat) => {
      const statusLabel = STATUS_LABELS[cat.status] ?? "On track";
      const barWidth = Math.max(0, Math.min(100, cat.sharePercent));
      return `<li
        class="overview-breakdown-row"
        data-breakdown-category="${escapeHtml(cat.id)}"
        data-status="${cat.status}"
      >
        <div class="overview-breakdown-row-top">
          <div class="overview-breakdown-title-wrap">
            <span class="overview-breakdown-name" data-breakdown-name>${escapeHtml(cat.name)}</span>
            <span
              class="budget-status-badge budget-status-${cat.status}"
              data-breakdown-status
            >${statusLabel}</span>
          </div>
          <div class="overview-breakdown-figures">
            <span class="overview-breakdown-amount tabular-nums" data-breakdown-amount>${escapeHtml(formatCents(cat.spentCents))}</span>
            <span class="overview-breakdown-share tabular-nums" data-breakdown-share>${escapeHtml(cat.shareLabel)}</span>
          </div>
        </div>
        <div
          class="overview-breakdown-track"
          role="progressbar"
          aria-label="${escapeHtml(cat.name)} share of monthly spending"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow="${Math.round(barWidth)}"
        >
          <div
            class="overview-breakdown-fill budget-progress-fill-${cat.status}"
            data-breakdown-bar
            style="width: ${barWidth.toFixed(2)}%"
          ></div>
        </div>
      </li>`;
    })
    .join("");

  return `
    <div class="overview-header-row">
      <div class="overview-header-copy">
        <h2 class="demo-panel-heading">Monthly Overview</h2>
        <p class="demo-panel-copy">
          Household cashflow snapshot for ${escapeHtml(formatMonthLabel(snapshot.activeMonth))}.
        </p>
      </div>
      <div class="budget-month-switcher" role="group" aria-label="Select overview month" data-overview-month-switcher>
        ${monthButtonsHtml}
      </div>
    </div>

    <div class="overview-kpi-grid" data-overview-kpis>
      <article class="overview-kpi-card" data-overview-kpi="net-balance">
        <span class="overview-kpi-label" data-kpi-label>Net Balance</span>
        <strong class="overview-kpi-value tabular-nums ${netBalanceTone}" data-kpi-value>${escapeHtml(formatCents(snapshot.netBalanceCents))}</strong>
        <span class="overview-kpi-meta">Across ${snapshot.accountCount} household accounts</span>
      </article>

      <article class="overview-kpi-card" data-overview-kpi="monthly-income">
        <span class="overview-kpi-label" data-kpi-label>Monthly Income</span>
        <strong class="overview-kpi-value tabular-nums budget-val-positive" data-kpi-value>${escapeHtml(formatCents(snapshot.monthlyIncomeCents))}</strong>
        <span class="overview-kpi-meta">${escapeHtml(formatMonthLabel(snapshot.activeMonth))} inflows</span>
      </article>

      <article class="overview-kpi-card" data-overview-kpi="monthly-spent">
        <span class="overview-kpi-label" data-kpi-label>Monthly Spent</span>
        <strong class="overview-kpi-value tabular-nums" data-kpi-value>${escapeHtml(formatCents(snapshot.monthlySpentCents))}</strong>
        <span class="overview-kpi-meta">Budgeted ${escapeHtml(formatCents(snapshot.totalBudgetedCents))}</span>
      </article>

      <article class="overview-kpi-card" data-overview-kpi="remaining-to-budget">
        <span class="overview-kpi-label" data-kpi-label>Remaining to Budget</span>
        <strong class="overview-kpi-value tabular-nums ${remainingTone}" data-kpi-value>${escapeHtml(formatCents(snapshot.remainingToBudgetCents))}</strong>
        <span class="overview-kpi-meta">Unallocated monthly income</span>
      </article>
    </div>

    <section class="overview-breakdown" data-overview-breakdown aria-labelledby="overview-breakdown-heading">
      <div class="overview-breakdown-header">
        <h3 id="overview-breakdown-heading" class="overview-breakdown-heading">Spending by Category</h3>
        <div class="overview-breakdown-legend" aria-label="Budget status distribution">
          ${legendHtml}
        </div>
      </div>

      <div class="overview-segmented-bar" aria-hidden="true">
        ${segmentsHtml}
      </div>

      <ul class="overview-breakdown-list">
        ${breakdownRowsHtml}
      </ul>
    </section>
  `;
}

export function mountOverviewView(panel, store) {
  if (!panel) {
    return { destroy() {} };
  }

  const render = () => {
    panel.innerHTML = renderOverviewHtml(store);
  };

  const onClick = (event) => {
    const monthBtn = event.target.closest("[data-overview-month-btn]");
    if (monthBtn && panel.contains(monthBtn)) {
      const month = monthBtn.getAttribute("data-overview-month-btn");
      if (month) {
        store.setActiveMonth(month);
      }
    }
  };

  panel.addEventListener("click", onClick);
  const unsubscribe = store.subscribe(render);
  render();

  return {
    destroy() {
      unsubscribe();
      panel.removeEventListener("click", onClick);
    },
  };
}
