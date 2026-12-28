import test from "node:test";
import assert from "node:assert/strict";

import * as contactModule from "../scripts/main.js";
import { createPosterHarness } from "./helpers/poster-harness.mjs";

let harness;

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

test("Contact copy-email module exposes only initCopyEmail with no unused clipboard export", () => {
  assert.deepEqual(Object.keys(contactModule), ["initCopyEmail"]);
  assert.equal(typeof contactModule.initCopyEmail, "function");
});

test("auto-initializes on load, copies email to clipboard, shows Copied badge, announces via aria-live, and resets after 2 seconds", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });

  try {
    await session.page.clock.install();
    await session.page.reload({ waitUntil: "load" });

    const beforeClick = await session.page.evaluate(() => {
      const trigger = document.querySelector("[data-contact-email]");
      const badge = trigger?.querySelector(".contact-copy-badge");
      const emailText = trigger?.querySelector(".contact-email-text");
      const status = document.querySelector("[data-copy-status]");
      return {
        email: trigger?.getAttribute("data-contact-email"),
        href: trigger?.getAttribute("href"),
        copiedAttr: trigger?.getAttribute("data-copied"),
        badgeOpacity: badge ? Number.parseFloat(getComputedStyle(badge).opacity) : null,
        emailTextOpacity: emailText ? Number.parseFloat(getComputedStyle(emailText).opacity) : null,
        statusRole: status?.getAttribute("role"),
        statusAriaLive: status?.getAttribute("aria-live"),
        statusText: status?.textContent ?? null,
      };
    });

    assert.equal(beforeClick.email, "gunner@example.com");
    assert.equal(beforeClick.href, "mailto:gunner@example.com");
    assert.equal(beforeClick.copiedAttr, null);
    assert.equal(beforeClick.badgeOpacity, 0, "Copied badge should start hidden");
    assert.equal(beforeClick.emailTextOpacity, 1, "Email text should start visible");
    assert.equal(beforeClick.statusRole, "status");
    assert.equal(beforeClick.statusAriaLive, "polite");
    assert.equal(beforeClick.statusText, "");

    await session.page.click("[data-contact-email]");

    const afterClick = await session.page.evaluate(async () => {
      const trigger = document.querySelector("[data-contact-email]");
      const badge = trigger?.querySelector(".contact-copy-badge");
      const emailText = trigger?.querySelector(".contact-email-text");
      const status = document.querySelector("[data-copy-status]");
      return {
        clipboardText: await navigator.clipboard.readText(),
        copiedAttr: trigger?.getAttribute("data-copied"),
        badgeOpacity: badge ? Number.parseFloat(getComputedStyle(badge).opacity) : null,
        emailTextOpacity: emailText ? Number.parseFloat(getComputedStyle(emailText).opacity) : null,
        statusText: status?.textContent ?? null,
      };
    });

    assert.equal(afterClick.clipboardText, "gunner@example.com");
    assert.equal(afterClick.copiedAttr, "true");
    assert.equal(afterClick.badgeOpacity, 1, "Copied badge should be visible after click");
    assert.equal(afterClick.emailTextOpacity, 0, "Email text should hide while Copied badge is shown");
    assert.equal(afterClick.statusText, "Copied gunner@example.com");

    await session.page.clock.runFor(1999);
    const beforeReset = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));
    assert.equal(beforeReset.copiedAttr, "true", "Copied state should remain active before 2000ms");
    assert.equal(beforeReset.statusText, "Copied gunner@example.com");

    await session.page.clock.runFor(1);
    const afterReset = await session.page.evaluate(() => {
      const trigger = document.querySelector("[data-contact-email]");
      const badge = trigger?.querySelector(".contact-copy-badge");
      const emailText = trigger?.querySelector(".contact-email-text");
      const status = document.querySelector("[data-copy-status]");
      return {
        copiedAttr: trigger?.getAttribute("data-copied"),
        badgeOpacity: badge ? Number.parseFloat(getComputedStyle(badge).opacity) : null,
        emailTextOpacity: emailText ? Number.parseFloat(getComputedStyle(emailText).opacity) : null,
        statusText: status?.textContent ?? null,
      };
    });

    assert.equal(afterReset.copiedAttr, null, "Copied state should reset after 2000ms");
    assert.equal(afterReset.badgeOpacity, 0, "Copied badge should return to hidden after 2000ms");
    assert.equal(afterReset.emailTextOpacity, 1, "Email text should return to visible after 2000ms");
    assert.equal(afterReset.statusText, "", "Live region should clear after 2000ms");
  } finally {
    await session.close();
  }
});

test("repeated clicks reset the two-second timer so Copied feedback stays active", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });

  try {
    await session.page.clock.install();
    await session.page.reload({ waitUntil: "load" });

    await session.page.click("[data-contact-email]");
    await session.page.waitForSelector('[data-contact-email][data-copied="true"]');
    await session.page.clock.runFor(1500);

    const beforeSecondClick = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));
    assert.equal(beforeSecondClick.copiedAttr, "true");
    assert.equal(beforeSecondClick.statusText, "Copied gunner@example.com");

    await session.page.click("[data-contact-email]");
    // Let the second async clipboard write settle before advancing the clock.
    await session.page.evaluate(() => navigator.clipboard.readText());
    await session.page.clock.runFor(1000);

    const afterOriginalDeadline = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));
    assert.equal(
      afterOriginalDeadline.copiedAttr,
      "true",
      "second click should have cleared the first 2000ms timer"
    );
    assert.equal(afterOriginalDeadline.statusText, "Copied gunner@example.com");

    await session.page.clock.runFor(1000);
    const afterSecondDeadline = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));
    assert.equal(afterSecondDeadline.copiedAttr, null, "state should reset 2000ms after second click");
    assert.equal(afterSecondDeadline.statusText, "");
  } finally {
    await session.close();
  }
});

test("probes clipboard capability once per click and falls back to execCommand when writeText rejects", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    await session.page.addInitScript(() => {
      window.__clipboardProbeCount = 0;
      window.__execCopyCalls = [];
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        get() {
          window.__clipboardProbeCount += 1;
          return {
            async writeText() {
              throw new Error("Permission denied");
            },
          };
        },
      });
      document.execCommand = (cmd) => {
        const active = document.activeElement;
        window.__execCopyCalls.push({
          cmd,
          value: active?.tagName === "TEXTAREA" ? active.value : null,
        });
        return cmd === "copy";
      };
    });
    await session.page.reload({ waitUntil: "load" });

    await session.page.click("[data-contact-email]");

    const result = await session.page.evaluate(() => {
      const trigger = document.querySelector("[data-contact-email]");
      const badge = trigger?.querySelector(".contact-copy-badge");
      const status = document.querySelector("[data-copy-status]");
      return {
        probeCount: window.__clipboardProbeCount,
        execCopyCalls: window.__execCopyCalls,
        remainingTextareas: document.querySelectorAll("textarea").length,
        copiedAttr: trigger?.getAttribute("data-copied"),
        badgeOpacity: badge ? Number.parseFloat(getComputedStyle(badge).opacity) : null,
        statusText: status?.textContent ?? null,
      };
    });

    assert.equal(result.probeCount, 1, "expected single-pass clipboard capability detection per click");
    assert.deepEqual(result.execCopyCalls, [{ cmd: "copy", value: "gunner@example.com" }]);
    assert.equal(result.remainingTextareas, 0, "temporary fallback textarea should be removed");
    assert.equal(result.copiedAttr, "true");
    assert.equal(result.badgeOpacity, 1);
    assert.equal(result.statusText, "Copied gunner@example.com");
  } finally {
    await session.close();
  }
});

test("leaves native mailto: navigation unblocked when clipboard APIs are unavailable", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    await session.page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(document, "execCommand", {
        configurable: true,
        value: undefined,
      });
    });
    await session.page.reload({ waitUntil: "load" });

    const pageErrors = [];
    session.page.on("pageerror", (error) => pageErrors.push(error));

    await session.page.evaluate(() => {
      window.__clickResult = null;
      document.addEventListener("click", (event) => {
        window.__clickResult = {
          defaultPrevented: event.defaultPrevented,
          href: event.target.closest("[data-contact-email]")?.getAttribute("href") ?? null,
        };
        // Prevent OS mail client launch in headless Chromium after observing defaultPrevented.
        event.preventDefault();
      });
    });

    await session.page.click("[data-contact-email]");

    const result = await session.page.evaluate(() => ({
      click: window.__clickResult,
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));

    assert.deepEqual(pageErrors, [], "unavailable clipboard must not throw uncaught errors");
    assert.deepEqual(result.click, {
      defaultPrevented: false,
      href: "mailto:gunner@example.com",
    });
    assert.equal(result.copiedAttr, null);
    assert.equal(result.statusText, "");
  } finally {
    await session.close();
  }
});

test("falls back to mailto: navigation without showing Copied when clipboard writes fail", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    await session.page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          async writeText() {
            throw new Error("NotAllowedError");
          },
        },
      });
      document.execCommand = () => {
        throw new Error("Blocked");
      };
    });
    await session.page.reload({ waitUntil: "load" });

    const pageErrors = [];
    session.page.on("pageerror", (error) => pageErrors.push(error));

    const cdp = await session.context.newCDPSession(session.page);
    await cdp.send("Page.enable");
    const requestedNavigations = [];
    cdp.on("Page.frameRequestedNavigation", (event) => {
      requestedNavigations.push(event.url);
    });

    await session.page.click("[data-contact-email]");
    // Yield a macrotask so async writeText rejection and fallback navigation settle.
    await session.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 20)));

    const result = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));

    assert.deepEqual(pageErrors, [], "clipboard failure fallback must not throw uncaught errors");
    assert.ok(
      requestedNavigations.includes("mailto:gunner@example.com"),
      `expected fallback navigation to mailto:gunner@example.com, observed: ${JSON.stringify(requestedNavigations)}`
    );
    assert.equal(result.copiedAttr, null, "must not show Copied when clipboard write fails");
    assert.equal(result.statusText, "", "must not announce Copied when clipboard write fails");
  } finally {
    await session.close();
  }
});

test("destroy() removes the click listener and cancels any pending reset timer", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });

  try {
    await session.page.clock.install();
    await session.page.reload({ waitUntil: "load" });

    const hasController = await session.page.evaluate(async () => {
      const { initCopyEmail } = await import("/scripts/main.js");
      window.__contactController = initCopyEmail();
      return typeof window.__contactController?.destroy === "function";
    });
    assert.equal(hasController, true, "initCopyEmail should return a controller with destroy()");

    // Trigger an active copy and schedule the 2-second reset timer.
    await session.page.click("[data-contact-email]");
    await session.page.waitForSelector('[data-contact-email][data-copied="true"]');

    // Tear down before the 2-second timer fires.
    await session.page.evaluate(() => {
      window.__contactController.destroy();
    });

    // Advancing past 2000ms proves the pending reset timer was cancelled.
    await session.page.clock.runFor(2500);
    const afterTimerWindow = await session.page.evaluate(() => ({
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));
    assert.equal(
      afterTimerWindow.copiedAttr,
      "true",
      "destroy() should cancel the pending reset timer"
    );
    assert.equal(afterTimerWindow.statusText, "Copied gunner@example.com");

    // Reset visible state and sentinel clipboard value, then verify clicks are no longer handled.
    await session.page.evaluate(async () => {
      const trigger = document.querySelector("[data-contact-email]");
      const status = document.querySelector("[data-copy-status]");
      delete trigger.dataset.copied;
      status.textContent = "";
      await navigator.clipboard.writeText("after-destroy");

      window.__afterDestroyDefaultPrevented = null;
      document.addEventListener(
        "click",
        (event) => {
          window.__afterDestroyDefaultPrevented = event.defaultPrevented;
          event.preventDefault();
        },
        { once: true }
      );
    });

    await session.page.click("[data-contact-email]");

    const afterDestroyClick = await session.page.evaluate(async () => ({
      defaultPrevented: window.__afterDestroyDefaultPrevented,
      clipboardText: await navigator.clipboard.readText(),
      copiedAttr: document.querySelector("[data-contact-email]")?.getAttribute("data-copied"),
      statusText: document.querySelector("[data-copy-status]")?.textContent ?? null,
    }));

    assert.equal(
      afterDestroyClick.defaultPrevented,
      false,
      "destroyed controller must not intercept clicks"
    );
    assert.equal(
      afterDestroyClick.clipboardText,
      "after-destroy",
      "destroyed controller must not write to clipboard on click"
    );
    assert.equal(afterDestroyClick.copiedAttr, null);
    assert.equal(afterDestroyClick.statusText, "");

    const missingRootResult = await session.page.evaluate(async () => {
      const { initCopyEmail } = await import("/scripts/main.js");
      return initCopyEmail(document.createElement("div"));
    });
    assert.equal(missingRootResult, null, "initCopyEmail should return null when no trigger exists");
  } finally {
    await session.close();
  }
});
