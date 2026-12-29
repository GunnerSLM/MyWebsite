import { computeAccountBalances, formatCents, formatMonthLabel } from "./state.js";
import {
  BUDGET_STATUSES,
  bindMonthSwitcherClick,
  escapeHtml,
  getStatusPresentation,
  renderMonthSwitcherHtml,
} from "./view-utils.js";

function computeOverviewSnapshot(store) {
  const state = store.getState();
  const activeMonth = store.getActiveMonth();
  const budget = store.getMonthBudget(activeMonth);
  const accounts = computeAccountBalances(state, activeMonth);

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

  const statusTotals = Object.fromEntries(BUDGET_STATUSES.map((status) => [status, 0]));
  for (const cat of categories) {
    if (cat.status in statusTotals) {
      statusTotals[cat.status] += cat.spentCents;
    }
  }

  const statusSegments = BUDGET_STATUSES.map((status) => {
    const cents = statusTotals[status];
    const percent = monthlySpentCents > 0 ? (cents * 100) / monthlySpentCents : 0;
    const { tone, label } = getStatusPresentation(status);
    return {
      status,
      tone,
      label,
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

  const monthSwitcherHtml = renderMonthSwitcherHtml({
    months: snapshot.months,
    activeMonth: snapshot.activeMonth,
    ariaLabel: "Select overview month",
    switcherAttr: "data-overview-month-switcher",
    buttonAttr: "data-overview-month-btn",
  });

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
        class="overview-segmented-slice budget-progress-fill-${seg.tone}"
        data-breakdown-segment="${seg.status}"
        style="width: ${seg.percent.toFixed(2)}%"
      ></div>`
    )
    .join("");

  const legendHtml = snapshot.statusSegments
    .map(
      (seg) => `<span class="overview-legend-item">
        <span class="overview-legend-dot budget-progress-fill-${seg.tone}" aria-hidden="true"></span>
        <span>${escapeHtml(seg.label)}</span>
        <strong class="tabular-nums">${escapeHtml(formatCents(seg.cents))}</strong>
      </span>`
    )
    .join("");

  const breakdownRowsHtml = snapshot.categories
    .map((cat) => {
      const { tone, label: statusLabel } = getStatusPresentation(cat.status);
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
              class="budget-status-badge budget-status-${tone}"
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
            class="overview-breakdown-fill budget-progress-fill-${tone}"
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
      ${monthSwitcherHtml}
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

  const unbindMonthClicks = bindMonthSwitcherClick(panel, store, "data-overview-month-btn");
  const unsubscribe = store.subscribe(render);
  render();

  return {
    destroy() {
      unsubscribe();
      unbindMonthClicks();
    },
  };
}
