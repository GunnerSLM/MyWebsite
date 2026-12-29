import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SOURCE_DIR = path.resolve(__dirname, "..");

const SITE_ENTRIES = Object.freeze(["index.html", "styles", "scripts", "assets", "projects"]);

async function collectHtmlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectHtmlFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push(fullPath);
    }
  }

  return files;
}

export async function stageSite({
  sourceDir = DEFAULT_SOURCE_DIR,
  outDir = path.join(sourceDir, "_site"),
  assetVersion,
} = {}) {
  const resolvedSource = path.resolve(sourceDir);
  const resolvedOut = path.resolve(outDir);

  if (resolvedOut === resolvedSource) {
    throw new Error("Refusing to stage into the source directory itself");
  }

  await rm(resolvedOut, { recursive: true, force: true });
  await mkdir(resolvedOut, { recursive: true });

  for (const entry of SITE_ENTRIES) {
    await cp(path.join(resolvedSource, entry), path.join(resolvedOut, entry), {
      recursive: true,
    });
  }

  const version = assetVersion ? String(assetVersion).trim().slice(0, 8) : "";
  if (version) {
    const htmlFiles = await collectHtmlFiles(resolvedOut);
    for (const htmlPath of htmlFiles) {
      const html = await readFile(htmlPath, "utf8");
      const stamped = html.replace(
        /((?:href|src)="(?!https?:|\/\/|data:|\/)[^"?]+\.(?:css|js))"/g,
        `$1?v=${version}"`
      );
      await writeFile(htmlPath, stamped);
    }
  }

  return { outDir: resolvedOut };
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  const outArg = process.argv[2];
  const outDir = outArg
    ? path.resolve(process.cwd(), outArg)
    : path.join(DEFAULT_SOURCE_DIR, "_site");

  await stageSite({ outDir, assetVersion: process.env.ASSET_VERSION });
}
