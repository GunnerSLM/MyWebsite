import { execFile } from "node:child_process";
import { lstat, stat, symlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

async function lstatOrNull(targetPath) {
  try {
    return await lstat(targetPath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

async function isDirectory(targetPath) {
  try {
    return (await stat(targetPath)).isDirectory();
  } catch (err) {
    if (err?.code === "ENOENT") {
      return false;
    }
    throw err;
  }
}

export async function resolveMainCheckoutRoot(repoRoot = DEFAULT_REPO_ROOT) {
  const resolvedRoot = path.resolve(repoRoot);
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["rev-parse", "--git-common-dir"],
      { cwd: resolvedRoot }
    );
    const commonGitDir = stdout.trim();
    if (!commonGitDir) {
      return null;
    }
    const resolvedGitDir = path.resolve(resolvedRoot, commonGitDir);
    if (path.basename(resolvedGitDir) !== ".git") {
      return null;
    }
    return path.dirname(resolvedGitDir);
  } catch {
    return null;
  }
}

export async function ensureWorktreeDeps({
  repoRoot = DEFAULT_REPO_ROOT,
  resolveMainCheckout = resolveMainCheckoutRoot,
} = {}) {
  const resolvedRoot = path.resolve(repoRoot);
  const localNodeModules = path.join(resolvedRoot, "node_modules");

  if (await lstatOrNull(localNodeModules)) {
    return { linked: false, reason: "present", target: localNodeModules };
  }

  const mainCheckoutRoot = await resolveMainCheckout(resolvedRoot);
  if (!mainCheckoutRoot) {
    return { linked: false, reason: "not-git-repo", target: null };
  }

  const resolvedMain = path.resolve(mainCheckoutRoot);
  if (resolvedMain === resolvedRoot) {
    return { linked: false, reason: "main-checkout", target: null };
  }

  const mainNodeModules = path.join(resolvedMain, "node_modules");
  if (!(await isDirectory(mainNodeModules))) {
    return { linked: false, reason: "main-node-modules-missing", target: mainNodeModules };
  }

  const symlinkType = process.platform === "win32" ? "junction" : "dir";
  await symlink(mainNodeModules, localNodeModules, symlinkType);
  return { linked: true, reason: "linked", target: mainNodeModules };
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  const result = await ensureWorktreeDeps();
  if (result.linked) {
    console.log(`Linked worktree node_modules -> ${result.target}`);
  }
}
