import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { initCopyEmail } from "../scripts/main.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function createFakeElement(attrs = {}) {
  const listeners = new Map();
  const attributes = new Map(Object.entries(attrs));
  const dataset = {};

  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("data-")) {
      const camel = key
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      dataset[camel] = value;
    }
  }

  return {
    dataset,
    textContent: "",
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(handler);
      if (idx !== -1) list.splice(idx, 1);
    },
    async dispatchClick() {
      let defaultPrevented = false;
      const event = {
        preventDefault() {
          defaultPrevented = true;
        },
        get defaultPrevented() {
          return defaultPrevented;
        },
      };
      for (const handler of listeners.get("click") || []) {
        await handler(event);
      }
      return event;
    },
  };
}

test("activating the email control copies the email, announces Copied, and resets after delay", async () => {
  const trigger = createFakeElement({
    "data-contact-email": "gunner@example.com",
  });
  const status = createFakeElement({
    role: "status",
    "aria-live": "polite",
  });

  const copiedValues = [];
  const fakeClipboard = {
    async writeText(text) {
      copiedValues.push(text);
    },
  };

  let scheduledCallback = null;
  let scheduledDelay = null;
  const fakeTimers = {
    setTimeout(fn, delay) {
      scheduledCallback = fn;
      scheduledDelay = delay;
      return 1;
    },
    clearTimeout() {},
  };

  initCopyEmail({
    trigger,
    status,
    navigator: { clipboard: fakeClipboard },
    timers: fakeTimers,
    resetDelayMs: 2000,
  });

  const event = await trigger.dispatchClick();

  assert.equal(event.defaultPrevented, true, "expected click to prevent mailto navigation when clipboard is available");
  assert.deepEqual(copiedValues, ["gunner@example.com"]);
  assert.equal(trigger.dataset.copied, "true", "expected visible copied state on email control");
  assert.match(status.textContent, /Copied/i, "expected accessible live region to announce Copied");
  assert.equal(scheduledDelay, 2000, "expected reset timer to use configured delay");

  scheduledCallback();

  assert.equal(trigger.dataset.copied, undefined, "expected copied state to reset after delay");
  assert.equal(status.textContent, "", "expected live region text to clear after delay");
});

test("falls back to execCommand copy when navigator.clipboard.writeText rejects", async () => {
  const trigger = createFakeElement({
    "data-contact-email": "gunner@example.com",
  });
  const status = createFakeElement({
    role: "status",
    "aria-live": "polite",
  });

  const appended = [];
  const removed = [];
  let selectedText = null;

  const fakeDoc = {
    body: {
      appendChild(node) {
        appended.push(node);
      },
      removeChild(node) {
        removed.push(node);
      },
    },
    createElement(tag) {
      assert.equal(tag, "textarea");
      const node = {
        value: "",
        style: {},
        setAttribute() {},
        select() {
          selectedText = node.value;
        },
      };
      return node;
    },
    execCommand(cmd) {
      assert.equal(cmd, "copy");
      return true;
    },
  };

  initCopyEmail({
    trigger,
    status,
    document: fakeDoc,
    navigator: {
      clipboard: {
        async writeText() {
          throw new Error("Permission denied");
        },
      },
    },
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  await trigger.dispatchClick();

  assert.equal(selectedText, "gunner@example.com", "expected fallback textarea to select email");
  assert.equal(appended.length, 1, "expected fallback textarea to be appended");
  assert.equal(removed.length, 1, "expected fallback textarea to be removed after copy");
  assert.equal(trigger.dataset.copied, "true", "expected Copied state after fallback succeeds");
  assert.match(status.textContent, /Copied/i);
});

test("degrades gracefully without throwing when clipboard is unavailable or fails", async () => {
  const triggerNoApi = createFakeElement({
    "data-contact-email": "gunner@example.com",
  });
  const statusNoApi = createFakeElement();

  initCopyEmail({
    trigger: triggerNoApi,
    status: statusNoApi,
    document: {},
    navigator: {},
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  const eventNoApi = await triggerNoApi.dispatchClick();
  assert.equal(
    eventNoApi.defaultPrevented,
    false,
    "when no clipboard API exists, native mailto link should not be blocked"
  );
  assert.equal(triggerNoApi.dataset.copied, undefined);
  assert.equal(statusNoApi.textContent, "");

  const triggerPartialDoc = createFakeElement({
    "data-contact-email": "gunner@example.com",
    href: "mailto:gunner@example.com",
  });
  const statusPartialDoc = createFakeElement();

  initCopyEmail({
    trigger: triggerPartialDoc,
    status: statusPartialDoc,
    document: { execCommand: () => true },
    navigator: {},
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  const eventPartialDoc = await triggerPartialDoc.dispatchClick();
  assert.equal(
    eventPartialDoc.defaultPrevented,
    false,
    "when document lacks body/createElement for execCommand fallback, native mailto link should not be blocked"
  );

  const triggerFailing = createFakeElement({
    "data-contact-email": "gunner@example.com",
    href: "mailto:gunner@example.com",
  });
  const statusFailing = createFakeElement();
  const navigatedUrls = [];

  initCopyEmail({
    trigger: triggerFailing,
    status: statusFailing,
    document: {
      body: { appendChild() {}, removeChild() {} },
      createElement() {
        return { value: "", style: {}, setAttribute() {}, select() {} };
      },
      execCommand() {
        throw new Error("Blocked");
      },
    },
    navigator: {
      clipboard: {
        async writeText() {
          throw new Error("NotAllowedError");
        },
      },
    },
    navigate(href) {
      navigatedUrls.push(href);
    },
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  await assert.doesNotReject(() => triggerFailing.dispatchClick());
  assert.deepEqual(
    navigatedUrls,
    ["mailto:gunner@example.com"],
    "expected failed clipboard write to fall back to navigating to the mailto: href"
  );
  assert.equal(triggerFailing.dataset.copied, undefined, "must not show Copied when copy fails");
  assert.equal(statusFailing.textContent, "", "must not announce Copied when copy fails");

  const assignedUrls = [];
  const triggerLocationFallback = createFakeElement({
    "data-contact-email": "gunner@example.com",
    href: "mailto:gunner@example.com",
  });

  initCopyEmail({
    trigger: triggerLocationFallback,
    status: createFakeElement(),
    document: {},
    navigator: {
      clipboard: {
        async writeText() {
          throw new Error("Permission denied");
        },
      },
    },
    location: {
      assign(href) {
        assignedUrls.push(href);
      },
    },
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  await assert.doesNotReject(() => triggerLocationFallback.dispatchClick());
  assert.deepEqual(
    assignedUrls,
    ["mailto:gunner@example.com"],
    "expected default fallback navigation to call location.assign with mailto: href"
  );

  const triggerThrowingNav = createFakeElement({
    "data-contact-email": "gunner@example.com",
    href: "mailto:gunner@example.com",
  });

  initCopyEmail({
    trigger: triggerThrowingNav,
    status: createFakeElement(),
    document: {},
    navigator: {
      clipboard: {
        async writeText() {
          throw new Error("Permission denied");
        },
      },
    },
    navigate() {
      throw new Error("Navigation blocked");
    },
    timers: { setTimeout: () => 1, clearTimeout: () => {} },
  });

  await assert.doesNotReject(
    () => triggerThrowingNav.dispatchClick(),
    "fallback navigation failure must never throw uncaught errors"
  );
});

test("repeated clicks clear the prior reset timer before scheduling a new one", async () => {
  const trigger = createFakeElement({
    "data-contact-email": "gunner@example.com",
  });
  const status = createFakeElement();

  let nextId = 10;
  const clearedIds = [];
  const fakeTimers = {
    setTimeout() {
      return ++nextId;
    },
    clearTimeout(id) {
      clearedIds.push(id);
    },
  };

  initCopyEmail({
    trigger,
    status,
    navigator: { clipboard: { async writeText() {} } },
    timers: fakeTimers,
  });

  await trigger.dispatchClick();
  await trigger.dispatchClick();

  assert.deepEqual(clearedIds, [11], "expected second click to clear the first reset timer");
});

test("index.html wires relative client script, visible Copied feedback, and aria-live status region", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  assert.match(
    html,
    /<script\b[^>]*type="module"[^>]*src="scripts\/main\.js"[^>]*><\/script>/i,
    "expected relative ES module script tag for scripts/main.js"
  );

  const footerMatch = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
  assert.ok(footerMatch, "expected <footer> contact bar");
  const footerHtml = footerMatch[1];

  assert.match(
    footerHtml,
    /data-contact-email="[^"]+@[^"]+"/i,
    "expected email control with data-contact-email attribute"
  );
  assert.match(
    footerHtml,
    /class="[^"]*contact-copy-badge[^"]*"[^>]*>\s*Copied\s*</i,
    "expected visible Copied confirmation badge inside contact bar"
  );
  assert.match(
    footerHtml,
    /role="status"[^>]*aria-live="polite"[^>]*data-copy-status/i,
    "expected accessible aria-live polite status region for copy confirmation"
  );
});

test("contact controls define focus-visible, hover, and Copied state feedback styles", async () => {
  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");

  assert.match(
    mainCss,
    /\.contact-link:focus-visible\s*\{[\s\S]*?outline\s*:\s*[^;]*var\(--color-focus-ring\)/,
    "expected visible focus-visible outline using --color-focus-ring"
  );
  assert.match(
    mainCss,
    /\.contact-link:hover\s*\{[\s\S]*?color\s*:\s*var\(--color-contact-hover\)/,
    "expected hover color transition on contact links"
  );
  assert.match(
    mainCss,
    /\.contact-email\[data-copied="true"\][\s\S]*?\.contact-copy-badge\s*\{[\s\S]*?opacity\s*:\s*1\s*;/,
    "expected Copied badge to become visible when data-copied=\"true\""
  );
  assert.match(
    mainCss,
    /\.sr-only\s*\{[\s\S]*?position\s*:\s*absolute\s*;/,
    "expected .sr-only utility class for accessible live region"
  );
});

test("Featured Projects define hover/focus lift, soft shadow, and warm-gold accent highlight", async () => {
  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");

  const projectHoverFocusMatch = mainCss.match(
    /\.project-link:hover,\s*\.project-link:focus-visible\s*\{([\s\S]*?)\}/
  );
  assert.ok(
    projectHoverFocusMatch,
    "expected shared hover and focus-visible interaction rule on .project-link"
  );
  assert.match(
    projectHoverFocusMatch[1],
    /transform\s*:\s*translateY\(/,
    "expected subtle upward lift on Project hover/focus"
  );
  assert.match(
    projectHoverFocusMatch[1],
    /box-shadow\s*:\s*var\(--shadow-project-hover\)/,
    "expected soft shadow token on Project hover/focus"
  );
  assert.match(
    projectHoverFocusMatch[1],
    /border-color\s*:\s*var\(--color-project-accent\)/,
    "expected high-contrast warm-gold border accent highlight on Project hover/focus"
  );

  assert.match(
    mainCss,
    /\.project-link:focus-visible\s*\{[\s\S]*?outline\s*:\s*[^;]*var\(--color-project-accent\)/,
    "expected high-contrast focus-visible outline on .project-link using --color-project-accent"
  );
  assert.match(
    mainCss,
    /\.project-link:hover\s+\.project-header,\s*\.project-link:focus-visible\s+\.project-header\s*\{[\s\S]*?border-bottom-color\s*:\s*var\(--color-project-accent\)/,
    "expected high-contrast warm-gold header divider accent on Project hover/focus"
  );
  assert.match(
    mainCss,
    /\.project-link:hover\s+\.project-title[\s\S]*?\.project-link:focus-visible\s+\.project-external-cue\s*\{[\s\S]*?color\s*:\s*var\(--color-project-accent\)/,
    "expected high-contrast warm-gold accent highlight on Project title and external-link indicator on hover/focus"
  );
});

test("styles define gentle entrance animations and suppress all motion under prefers-reduced-motion: reduce", async () => {
  const tokensCss = await readFile(path.join(rootDir, "styles/tokens.css"), "utf8");
  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");

  assert.match(tokensCss, /--duration-fast\s*:/, "expected --duration-fast motion token");
  assert.match(tokensCss, /--duration-entrance\s*:/, "expected --duration-entrance motion token");
  assert.match(tokensCss, /--ease-out\s*:/, "expected --ease-out motion token");

  assert.match(mainCss, /@keyframes\s+[a-z0-9_-]+/i, "expected entrance keyframes in styles/main.css");
  for (const zone of [
    ".zone-nameplate",
    ".zone-portrait",
    ".zone-projects",
    ".zone-about",
    ".zone-contact",
  ]) {
    const zoneRule = mainCss.match(new RegExp(`\\${zone}\\s*\\{[\\s\\S]*?\\}`));
    assert.ok(zoneRule, `expected rule for ${zone}`);
    assert.match(zoneRule[0], /animation\s*:/, `expected understated entrance animation on ${zone}`);
  }

  const reducedMotionMatch = mainCss.match(
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{([\s\S]*)\}\s*$/
  );
  assert.ok(reducedMotionMatch, "expected @media (prefers-reduced-motion: reduce) block");
  const reducedMotionBody = reducedMotionMatch[1];
  assert.match(
    reducedMotionBody,
    /animation\s*:\s*none\s*!important\s*;/,
    "expected reduced-motion block to disable animations"
  );
  assert.match(
    reducedMotionBody,
    /transition\s*:\s*none\s*!important\s*;/,
    "expected reduced-motion block to disable transitions"
  );
  assert.match(
    reducedMotionBody,
    /\.project-link:hover[\s\S]*?\.project-link:focus-visible[\s\S]*?transform\s*:\s*none\s*;/,
    "expected reduced-motion block to disable Project hover/focus lift transforms while retaining color and focus feedback"
  );
});
