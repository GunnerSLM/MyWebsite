import { access, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createPosterHarness } from "../tests/helpers/poster-harness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.resolve(rootDir, process.argv[2] ?? ".tmp/shots");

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

async function discoverDemoEntries() {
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

async function main() {
  await mkdir(outDir, { recursive: true });
  const harness = await createPosterHarness({ rootDir });

  try {
    // 1. Poster screenshots
    for (const shot of VIEWPORTS) {
      const { page, close } = await harness.openPoster({
        viewport: shot.viewport,
        blockExternal: false,
      });
      try {
        await page.evaluate(() => document.fonts?.ready);
        const filePath = path.join(outDir, `${shot.label}.png`);
        await page.screenshot({ path: filePath, fullPage: shot.fullPage });
        console.log(`Saved ${path.relative(rootDir, filePath)}`);
      } finally {
        await close();
      }
    }

    // 2. Auto-discovered Project Demo screenshots (light + dark if toggle present)
    const demos = await discoverDemoEntries();
    for (const demo of demos) {
      for (const shot of VIEWPORTS) {
        const { page, close } = await harness.openPoster({
          entry: demo.entry,
          viewport: shot.viewport,
          blockExternal: false,
        });
        try {
          await page.evaluate(() => document.fonts?.ready);
          const lightPath = path.join(outDir, `${demo.slug}-${shot.label}-light.png`);
          await page.screenshot({ path: lightPath, fullPage: true });
          console.log(`Saved ${path.relative(rootDir, lightPath)}`);

          const themeToggle = page.locator("[data-theme-toggle]");
          if ((await themeToggle.count()) > 0) {
            await themeToggle.click();
            const darkPath = path.join(outDir, `${demo.slug}-${shot.label}-dark.png`);
            await page.screenshot({ path: darkPath, fullPage: true });
            console.log(`Saved ${path.relative(rootDir, darkPath)}`);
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

main();
