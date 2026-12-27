const DEFAULT_RESET_DELAY_MS = 2000;

function getClipboardCapabilities(env = {}) {
  const nav = env.navigator ?? (typeof navigator !== "undefined" ? navigator : undefined);
  const doc = env.document ?? (typeof document !== "undefined" ? document : undefined);
  const canUseAsyncClipboard = Boolean(
    nav?.clipboard && typeof nav.clipboard.writeText === "function"
  );
  const canUseExecCommand = Boolean(
    doc?.body &&
      typeof doc.createElement === "function" &&
      typeof doc.execCommand === "function"
  );

  return {
    nav,
    doc,
    canUseAsyncClipboard,
    canUseExecCommand,
    canCopy: canUseAsyncClipboard || canUseExecCommand,
  };
}

function defaultNavigate(href, loc) {
  if (!href || !loc) {
    return;
  }
  if (typeof loc.assign === "function") {
    loc.assign(href);
  } else {
    loc.href = href;
  }
}

export async function copyToClipboard(text, env = {}) {
  const { nav, doc, canUseAsyncClipboard, canUseExecCommand } = getClipboardCapabilities(env);

  if (canUseAsyncClipboard) {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback
    }
  }

  if (canUseExecCommand) {
    const textarea = doc.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    doc.body.appendChild(textarea);
    try {
      textarea.select();
      return Boolean(doc.execCommand("copy"));
    } catch {
      return false;
    } finally {
      doc.body.removeChild(textarea);
    }
  }

  return false;
}

export function initCopyEmail(options = {}) {
  const doc = options.document ?? (typeof document !== "undefined" ? document : undefined);
  const trigger = options.trigger ?? doc?.querySelector("[data-contact-email]") ?? null;
  if (!trigger) {
    return null;
  }

  const status = options.status ?? doc?.querySelector("[data-copy-status]") ?? null;
  const nav = options.navigator ?? (typeof navigator !== "undefined" ? navigator : undefined);
  const loc = options.location ?? (typeof location !== "undefined" ? location : undefined);
  const navigate = options.navigate ?? ((href) => defaultNavigate(href, loc));
  const timers = options.timers ?? globalThis;
  const resetDelayMs = options.resetDelayMs ?? DEFAULT_RESET_DELAY_MS;

  let resetTimerId = null;

  const clearResetTimer = () => {
    if (resetTimerId !== null) {
      timers.clearTimeout(resetTimerId);
      resetTimerId = null;
    }
  };

  const resetFeedback = () => {
    delete trigger.dataset.copied;
    if (status) {
      status.textContent = "";
    }
    resetTimerId = null;
  };

  const handleClick = async (event) => {
    const email = trigger.dataset.contactEmail || trigger.getAttribute("data-contact-email");
    if (!email) {
      return;
    }

    const { canCopy } = getClipboardCapabilities({ navigator: nav, document: doc });
    if (!canCopy) {
      return;
    }

    event.preventDefault();

    const copied = await copyToClipboard(email, { navigator: nav, document: doc });
    if (!copied) {
      const href = trigger.getAttribute("href") || `mailto:${email}`;
      try {
        navigate(href);
      } catch {
        // Ignore fallback navigation errors in restricted environments
      }
      return;
    }

    clearResetTimer();
    trigger.dataset.copied = "true";
    if (status) {
      status.textContent = `Copied ${email}`;
    }
    resetTimerId = timers.setTimeout(resetFeedback, resetDelayMs);
  };

  trigger.addEventListener("click", handleClick);

  return {
    destroy() {
      clearResetTimer();
      trigger.removeEventListener("click", handleClick);
    },
  };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initCopyEmail(), { once: true });
  } else {
    initCopyEmail();
  }
}
