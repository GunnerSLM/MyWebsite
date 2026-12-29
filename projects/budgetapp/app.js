import { createBudgetStore } from "./state.js";
import { mountOverviewView } from "./overview-view.js";
import { mountBudgetView } from "./budget-view.js";
import { mountTransactionsView } from "./transactions-view.js";
import { mountQuickAdd } from "./quick-add.js";

const THEME_STORAGE_KEY = "budgetapp-demo-theme";

function readStoredTheme() {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "dark" || value === "light" ? value : "light";
  } catch {
    return "light";
  }
}

function writeStoredTheme(theme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Graceful in-memory fallback when localStorage is unavailable
  }
}

export function initDemoShell(root = document) {
  const workspace = root.querySelector(".demo-workspace");
  const themeToggle = root.querySelector("[data-theme-toggle]");
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const resetButton = root.querySelector("[data-reset-demo]");
  const statusRegion = root.querySelector("[data-demo-status]");

  if (!workspace) {
    return { destroy() {} };
  }

  const applyTheme = (theme) => {
    const normalized = theme === "dark" ? "dark" : "light";
    workspace.setAttribute("data-theme", normalized);
    if (themeToggle) {
      const isDark = normalized === "dark";
      themeToggle.setAttribute("aria-pressed", String(isDark));
      themeToggle.textContent = isDark ? "Light mode" : "Dark mode";
    }
  };

  applyTheme(readStoredTheme());

  const onThemeToggle = () => {
    const current = workspace.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next = current === "dark" ? "light" : "dark";
    applyTheme(next);
    writeStoredTheme(next);
  };

  if (themeToggle) {
    themeToggle.addEventListener("click", onThemeToggle);
  }

  const activateTab = (targetTab, { moveFocus = false } = {}) => {
    for (const tab of tabs) {
      const isSelected = tab === targetTab;
      tab.setAttribute("aria-selected", String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
      const panelId = tab.getAttribute("aria-controls");
      const panel = panelId ? root.getElementById(panelId) : null;
      if (panel) {
        panel.hidden = !isSelected;
      }
    }
    if (moveFocus) {
      targetTab.focus();
    }
  };

  const tabClickHandlers = new Map();
  const tabKeyHandlers = new Map();

  for (const [index, tab] of tabs.entries()) {
    const onClick = () => activateTab(tab);
    const onKeyDown = (event) => {
      let nextIndex = null;
      if (event.key === "ArrowRight") {
        nextIndex = (index + 1) % tabs.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (index - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = tabs.length - 1;
      }

      if (nextIndex !== null) {
        event.preventDefault();
        activateTab(tabs[nextIndex], { moveFocus: true });
      }
    };

    tab.addEventListener("click", onClick);
    tab.addEventListener("keydown", onKeyDown);
    tabClickHandlers.set(tab, onClick);
    tabKeyHandlers.set(tab, onKeyDown);
  }

  const announce = (message) => {
    if (statusRegion) {
      statusRegion.textContent = message;
    }
  };

  const store = createBudgetStore();
  const overviewPanel = root.getElementById("panel-overview");
  const overviewView = mountOverviewView(overviewPanel, store);
  const budgetPanel = root.getElementById("panel-budget");
  const budgetView = mountBudgetView(budgetPanel, store);
  const transactionsPanel = root.getElementById("panel-transactions");
  const transactionsView = mountTransactionsView(transactionsPanel, store, {
    onStatus: announce,
  });
  const quickAdd = mountQuickAdd(root, store, {
    onStatus: announce,
  });

  const onResetClick = () => {
    store.reset();
    root.dispatchEvent(new CustomEvent("budgetapp:reset", { bubbles: true }));
    announce("Demo reset to initial state.");
  };

  if (resetButton) {
    resetButton.addEventListener("click", onResetClick);
  }

  return {
    store,
    destroy() {
      overviewView.destroy();
      budgetView.destroy();
      transactionsView.destroy();
      quickAdd.destroy();
      if (themeToggle) {
        themeToggle.removeEventListener("click", onThemeToggle);
      }
      for (const tab of tabs) {
        tab.removeEventListener("click", tabClickHandlers.get(tab));
        tab.removeEventListener("keydown", tabKeyHandlers.get(tab));
      }
      if (resetButton) {
        resetButton.removeEventListener("click", onResetClick);
      }
    },
  };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initDemoShell(document), { once: true });
  } else {
    initDemoShell(document);
  }
}
