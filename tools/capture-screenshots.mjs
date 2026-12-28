import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createPosterHarness } from "../tests/helpers/poster-harness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.resolve(rootDir, process.argv[2] ?? ".tmp/shots");

const SHOTS = [
  { name: "desktop", viewport: "desktopWide", fullPage: false },
  { name: "mobile", viewport: "mobile", fullPage: true },
];

async function main() {
  await mkdir(outDir, { recursive: true });
  const harness = await createPosterHarness({ rootDir });

  try {
    for (const shot of SHOTS) {
      const { page, close } = await harness.openPoster({
        viewport: shot.viewport,
        blockExternal: false,
      });
      try {
        await page.evaluate(() => document.fonts?.ready);
        const filePath = path.join(outDir, `${shot.name}.png`);
        await page.screenshot({ path: filePath, fullPage: shot.fullPage });
        console.log(`Saved ${path.relative(rootDir, filePath)}`);
      } finally {
        await close();
      }
    }
  } finally {
    await harness.close();
  }
}

main();
