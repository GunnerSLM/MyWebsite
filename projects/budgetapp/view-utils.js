import { formatMonthLabel } from "./state.js";

export const BUDGET_STATUSES = Object.freeze(["healthy", "warning", "overspent"]);

export const STATUS_LABELS = Object.freeze({
  healthy: "On track",
  warning: "Nearing limit",
  overspent: "Overspent",
});

export const STATUS_TONES = Object.freeze({
  healthy: "sage",
  warning: "amber",
  overspent: "terracotta",
});

export function getStatusPresentation(status) {
  return {
    status,
    tone: STATUS_TONES[status] ?? "sage",
    label: STATUS_LABELS[status] ?? "On track",
  };
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderMonthSwitcherHtml({
  months,
  activeMonth,
  ariaLabel,
  switcherAttr,
  buttonAttr,
}) {
  const buttonsHtml = months
    .map((month) => {
      const isActive = month === activeMonth;
      return `<button
        type="button"
        class="budget-month-btn"
        ${buttonAttr}="${escapeHtml(month)}"
        aria-pressed="${isActive ? "true" : "false"}"
      >${escapeHtml(formatMonthLabel(month))}</button>`;
    })
    .join("");

  return `<div class="budget-month-switcher" role="group" aria-label="${escapeHtml(ariaLabel)}" ${switcherAttr}>
        ${buttonsHtml}
      </div>`;
}

export function bindMonthSwitcherClick(panel, store, buttonAttr) {
  const selector = `[${buttonAttr}]`;
  const onClick = (event) => {
    const monthBtn = event.target.closest(selector);
    if (monthBtn && panel.contains(monthBtn)) {
      const month = monthBtn.getAttribute(buttonAttr);
      if (month) {
        store.setActiveMonth(month);
      }
    }
  };
  panel.addEventListener("click", onClick);
  return () => {
    panel.removeEventListener("click", onClick);
  };
}
