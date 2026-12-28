import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SOURCE_DIR = path.resolve(__dirname, "..");

const SITE_ENTRIES = Object.freeze(["index.html", "styles", "scripts", "assets"]);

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
    const indexPath = path.join(resolvedOut, "index.html");
    const html = await readFile(indexPath, "utf8");
    const stamped = html.replace(
      /((?:href|src)="(?:styles|scripts)\/[^"?]+\.(?:css|js))"/g,
      `$1?v=${version}"`
    );
    await writeFile(indexPath, stamped);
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
