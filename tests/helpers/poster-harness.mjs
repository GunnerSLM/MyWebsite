import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { startStaticServer } from "./static-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRootDir = path.resolve(__dirname, "../..");

export const VIEWPORT_PRESETS = Object.freeze({
  desktopWide: Object.freeze({ width: 1440, height: 900 }),
  desktopCompact: Object.freeze({ width: 1280, height: 720 }),
  tablet: Object.freeze({ width: 1024, height: 768 }),
  shortDesktop: Object.freeze({ width: 1280, height: 620 }),
  mobile: Object.freeze({ width: 375, height: 812 }),
});

function resolveViewport(viewport) {
  if (typeof viewport === "string") {
    const preset = VIEWPORT_PRESETS[viewport];
    if (!preset) {
      throw new Error(
        `Unknown viewport preset "${viewport}". Expected one of: ${Object.keys(VIEWPORT_PRESETS).join(", ")}`
      );
    }
    return { ...preset };
  }
  if (
    viewport &&
    typeof viewport.width === "number" &&
    typeof viewport.height === "number"
  ) {
    return { width: viewport.width, height: viewport.height };
  }
  throw new Error("Viewport must be a preset name or { width, height } object");
}

export async function createPosterHarness({
  rootDir = defaultRootDir,
  basePrefix = "/",
} = {}) {
  const server = await startStaticServer({ rootDir, basePrefix });
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    await server.close();
    throw error;
  }

  const openContexts = new Set();
  const origin = new URL(server.baseUrl).origin;
  let closed = false;

  async function openPoster({
    viewport = "desktopWide",
    reducedMotion = false,
    colorScheme = "light",
    javaScriptEnabled = true,
    entry = "index.html",
    blockExternal = true,
    permissions = [],
  } = {}) {
    if (closed) {
      throw new Error("Cannot open Poster after harness has been closed");
    }

    const context = await browser.newContext({
      viewport: resolveViewport(viewport),
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
      colorScheme,
      javaScriptEnabled,
      permissions,
    });
    openContexts.add(context);

    if (blockExternal) {
      await context.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) {
          return route.continue();
        }
        return route.abort();
      });
    }

    const page = await context.newPage();
    const targetUrl = new URL(entry, server.baseUrl).href;
    await page.goto(targetUrl, { waitUntil: "load" });

    async function close() {
      if (!openContexts.has(context)) return;
      openContexts.delete(context);
      await context.close();
    }

    return { page, context, close };
  }

  async function close() {
    if (closed) return;
    closed = true;

    const contexts = [...openContexts];
    openContexts.clear();
    await Promise.allSettled(contexts.map((ctx) => ctx.close()));
    await browser.close();
    await server.close();
  }

  return {
    baseUrl: server.baseUrl,
    openPoster,
    close,
  };
}
