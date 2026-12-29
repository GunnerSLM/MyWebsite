const RESET_DELAY_MS = 2000;
const activeControllers = new WeakMap();

function copyWithExecCommand(doc, text) {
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

function fallbackToMailto(href) {
  if (!href || typeof location === "undefined") {
    return;
  }
  try {
    if (typeof location.assign === "function") {
      location.assign(href);
    } else {
      location.href = href;
    }
  } catch {
    // Ignore fallback navigation errors in restricted environments
  }
}

export function initCopyEmail(root = typeof document !== "undefined" ? document : null) {
  const trigger = root?.querySelector?.("[data-contact-email]") ?? null;
  if (!trigger) {
    return null;
  }

  activeControllers.get(trigger)?.destroy();

  const status = root?.querySelector?.("[data-copy-status]") ?? null;
  let resetTimerId = null;

  const clearResetTimer = () => {
    if (resetTimerId !== null) {
      clearTimeout(resetTimerId);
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

    const doc = trigger.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const clipboard = nav?.clipboard;
    const canUseAsyncClipboard = typeof clipboard?.writeText === "function";
    const canUseExecCommand = Boolean(
      doc?.body &&
        typeof doc.createElement === "function" &&
        typeof doc.execCommand === "function"
    );

    if (!canUseAsyncClipboard && !canUseExecCommand) {
      return;
    }

    event.preventDefault();

    let copied = false;
    if (canUseAsyncClipboard) {
      try {
        await clipboard.writeText(email);
        copied = true;
      } catch {
        // Fall through to legacy execCommand fallback
      }
    }

    if (!copied && canUseExecCommand) {
      copied = copyWithExecCommand(doc, email);
    }

    if (!copied) {
      fallbackToMailto(trigger.getAttribute("href") || `mailto:${email}`);
      return;
    }

    clearResetTimer();
    trigger.dataset.copied = "true";
    if (status) {
      status.textContent = `Copied ${email}`;
    }
    resetTimerId = setTimeout(resetFeedback, RESET_DELAY_MS);
  };

  trigger.addEventListener("click", handleClick);

  const controller = {
    destroy() {
      clearResetTimer();
      trigger.removeEventListener("click", handleClick);
      if (activeControllers.get(trigger) === controller) {
        activeControllers.delete(trigger);
      }
    },
  };

  activeControllers.set(trigger, controller);
  return controller;
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initCopyEmail(), { once: true });
  } else {
    initCopyEmail();
  }
}
