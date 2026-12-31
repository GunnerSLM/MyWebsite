import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveMainCheckoutRoot } from "./ensure-worktree-deps.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_TARGET_DIR = path.join(DEFAULT_REPO_ROOT, "projects", "budgetapp");
const EXCLUDED_DIST_ENTRIES = new Set(["sw.js", "manifest.webmanifest"]);

function defaultRunBuild(upstreamDir) {
  return new Promise((resolve, reject) => {
    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(npmCmd, ["run", "build:demo"], {
      cwd: upstreamDir,
      env: process.env,
      stdio: "inherit",
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Upstream demo build ("npm run build:demo") failed in ${upstreamDir} with exit code ${code}.`
          )
        );
      }
    });
  });
}

async function resolveUpstreamDir({
  upstreamDir,
  env,
  repoRoot,
  resolveMainCheckout = resolveMainCheckoutRoot,
}) {
  if (typeof upstreamDir === "string" && upstreamDir.trim()) {
    return path.resolve(repoRoot, upstreamDir.trim());
  }

  const envDir = typeof env?.BUDGETAPP_DIR === "string" ? env.BUDGETAPP_DIR.trim() : "";
  if (envDir) {
    return path.resolve(repoRoot, envDir);
  }

  const siblingDir = path.resolve(repoRoot, "..", "budgetapp");
  if (await isDirectory(siblingDir)) {
    return siblingDir;
  }

  const mainCheckoutRoot = await resolveMainCheckout(repoRoot);
  if (mainCheckoutRoot && path.resolve(mainCheckoutRoot) !== path.resolve(repoRoot)) {
    const mainSiblingDir = path.resolve(mainCheckoutRoot, "..", "budgetapp");
    if (await isDirectory(mainSiblingDir)) {
      return mainSiblingDir;
    }
  }

  return siblingDir;
}

async function statOrNull(targetPath) {
  try {
    return await stat(targetPath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

async function isDirectory(targetPath) {
  return (await statOrNull(targetPath))?.isDirectory() ?? false;
}

async function isFile(targetPath) {
  return (await statOrNull(targetPath))?.isFile() ?? false;
}

async function pathExists(targetPath) {
  return (await statOrNull(targetPath)) !== null;
}

async function replaceDirectoryAtomically(stageDir, targetDir) {
  const parentDir = path.dirname(targetDir);
  const baseName = path.basename(targetDir);
  const targetExisted = await pathExists(targetDir);
  let backupDir = null;

  if (targetExisted) {
    backupDir = path.join(
      parentDir,
      `.${baseName}.backup-${process.pid}-${Date.now()}`
    );
    await rename(targetDir, backupDir);
  }

  try {
    await rename(stageDir, targetDir);
  } catch (err) {
    if (backupDir) {
      await rename(backupDir, targetDir);
    }
    throw err;
  }

  if (backupDir) {
    await rm(backupDir, { recursive: true, force: true });
  }
}

export async function syncBudgetAppDemo({
  upstreamDir,
  targetDir = DEFAULT_TARGET_DIR,
  repoRoot = DEFAULT_REPO_ROOT,
  env = process.env,
  runBuild = defaultRunBuild,
  resolveMainCheckout = resolveMainCheckoutRoot,
} = {}) {
  const resolvedRepoRoot = path.resolve(repoRoot);
  const resolvedUpstream = await resolveUpstreamDir({
    upstreamDir,
    env,
    repoRoot: resolvedRepoRoot,
    resolveMainCheckout,
  });
  const resolvedTarget = path.resolve(targetDir);
  const demoDistDir = path.join(resolvedUpstream, "client", "dist-demo");
  const legacyDistDir = path.join(resolvedUpstream, "client", "dist");

  if (!(await isDirectory(resolvedUpstream))) {
    throw new Error(
      `Upstream BudgetApp directory not found at ${resolvedUpstream}. Set BUDGETAPP_DIR or clone budgetapp at ../budgetapp.`
    );
  }

  await runBuild(resolvedUpstream);

  const distDir = (await isDirectory(demoDistDir)) ? demoDistDir : legacyDistDir;

  if (!(await isDirectory(distDir))) {
    throw new Error(
      `Compiled BudgetApp demo build output directory not found at ${demoDistDir} or ${legacyDistDir}. Verify "npm run build:demo" in ${resolvedUpstream} emits client/dist-demo (or client/dist).`
    );
  }

  const indexHtmlPath = path.join(distDir, "index.html");
  if (!(await isFile(indexHtmlPath))) {
    throw new Error(
      `Compiled BudgetApp demo build output is missing index.html at ${indexHtmlPath}.`
    );
  }

  const targetParent = path.dirname(resolvedTarget);
  await mkdir(targetParent, { recursive: true });
  const stageDir = await mkdtemp(
    path.join(targetParent, `.${path.basename(resolvedTarget)}-stage-`)
  );

  try {
    const entries = await readdir(distDir, { withFileTypes: true });
    for (const entry of entries) {
      if (EXCLUDED_DIST_ENTRIES.has(entry.name)) {
        continue;
      }
      await cp(
        path.join(distDir, entry.name),
        path.join(stageDir, entry.name),
        { recursive: true }
      );
    }

    await replaceDirectoryAtomically(stageDir, resolvedTarget);
  } catch (err) {
    await rm(stageDir, { recursive: true, force: true });
    throw err;
  }

  return {
    upstreamDir: resolvedUpstream,
    distDir,
    targetDir: resolvedTarget,
  };
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  try {
    const result = await syncBudgetAppDemo({ env: process.env });
    console.log(
      `Synced BudgetApp Project Demo from ${result.distDir} -> ${result.targetDir}`
    );
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
