import { access, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createPosterHarness } from "../tests/helpers/poster-harness.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, "..");

const VIEWPORTS = [
  { label: "desktop", viewport: "desktopWide", fullPage: false },
  { label: "mobile", viewport: "mobile", fullPage: true },
];

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function discoverDemoEntries(rootDir) {
  const projectsDir = path.join(rootDir, "projects");
  if (!(await fileExists(projectsDir))) {
    return [];
  }

  const entries = await readdir(projectsDir, { withFileTypes: true });
  const demos = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const indexFile = path.join(projectsDir, entry.name, "index.html");
    if (await fileExists(indexFile)) {
      demos.push({ slug: entry.name, entry: `projects/${entry.name}/` });
    }
  }
  return demos.sort((a, b) => a.slug.localeCompare(b.slug));
}

async function waitForDemoReady(page) {
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  const topBar = page.locator('[data-demo-top-bar="true"]').first();
  if ((await topBar.count()) > 0) {
    await topBar.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  }
  await page.evaluate(() => document.fonts?.ready);
}

async function toggleDemoTheme(page) {
  const visibleToggle = page.locator("[data-theme-toggle]:visible").first();
  if ((await visibleToggle.count()) > 0) {
    await visibleToggle.click();
    return true;
  }

  const moreButton = page.getByRole("button", { name: /^more$/i }).first();
  if ((await moreButton.count()) > 0 && (await moreButton.isVisible())) {
    await moreButton.click();
    const sheetToggle = page.locator("[data-theme-toggle]:visible").first();
    const toggleAppeared = await sheetToggle
      .waitFor({ state: "visible", timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    if (!toggleAppeared) {
      await page.keyboard.press("Escape").catch(() => {});
      return false;
    }
    await sheetToggle.click();
    await page.keyboard.press("Escape");
    await sheetToggle.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    return true;
  }

  return false;
}

export async function captureScreenshots({
  rootDir = DEFAULT_ROOT_DIR,
  outDir = path.resolve(rootDir, ".tmp/shots"),
  blockExternal = false,
  silent = false,
} = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOutDir = path.resolve(resolvedRoot, outDir);
  const log = (filePath) => {
    if (!silent) {
      console.log(`Saved ${path.relative(resolvedRoot, filePath)}`);
    }
  };

  await mkdir(resolvedOutDir, { recursive: true });
  const harness = await createPosterHarness({ rootDir: resolvedRoot });

  try {
    // 1. Poster screenshots
    for (const shot of VIEWPORTS) {
      const { page, close } = await harness.openPoster({
        viewport: shot.viewport,
        blockExternal,
      });
      try {
        await page.evaluate(() => document.fonts?.ready);
        const filePath = path.join(resolvedOutDir, `${shot.label}.png`);
        await page.screenshot({ path: filePath, fullPage: shot.fullPage });
        log(filePath);
      } finally {
        await close();
      }
    }

    // 2. Auto-discovered Project Demo screenshots (light + dark if toggle present)
    const demos = await discoverDemoEntries(resolvedRoot);
    for (const demo of demos) {
      for (const shot of VIEWPORTS) {
        const { page, close } = await harness.openPoster({
          entry: demo.entry,
          viewport: shot.viewport,
          blockExternal,
        });
        try {
          await waitForDemoReady(page);
          const lightPath = path.join(resolvedOutDir, `${demo.slug}-${shot.label}-light.png`);
          await page.screenshot({ path: lightPath, fullPage: true });
          log(lightPath);

          if (await toggleDemoTheme(page)) {
            const darkPath = path.join(resolvedOutDir, `${demo.slug}-${shot.label}-dark.png`);
            await page.screenshot({ path: darkPath, fullPage: true });
            log(darkPath);
          }
        } finally {
          await close();
        }
      }
    }
  } finally {
    await harness.close();
  }
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  await captureScreenshots({
    outDir: process.argv[2] ?? ".tmp/shots",
  });
}
