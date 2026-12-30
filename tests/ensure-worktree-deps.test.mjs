import test from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readlink, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { ensureWorktreeDeps } from "../tools/ensure-worktree-deps.mjs";

test("ensureWorktreeDeps symlinks node_modules from main checkout in a linked worktree", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-worktree-deps-"));
  const mainCheckout = path.join(tempRoot, "main-checkout");
  const worktree = path.join(tempRoot, "linked-worktree");

  await mkdir(path.join(mainCheckout, "node_modules", "playwright"), { recursive: true });
  await writeFile(path.join(mainCheckout, "node_modules", "playwright", "index.js"), "");
  await mkdir(worktree, { recursive: true });

  try {
    const result = await ensureWorktreeDeps({
      repoRoot: worktree,
      resolveMainCheckout: async () => mainCheckout,
    });

    assert.equal(result.linked, true);
    assert.equal(result.target, path.join(mainCheckout, "node_modules"));

    const linkStat = await lstat(path.join(worktree, "node_modules"));
    assert.equal(linkStat.isSymbolicLink(), true);
    assert.equal(
      await readlink(path.join(worktree, "node_modules")),
      path.join(mainCheckout, "node_modules")
    );

    const secondRun = await ensureWorktreeDeps({
      repoRoot: worktree,
      resolveMainCheckout: async () => mainCheckout,
    });
    assert.equal(secondRun.linked, false);
    assert.equal(secondRun.reason, "present");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("ensureWorktreeDeps is a no-op in the main checkout or when main node_modules is missing", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-worktree-noop-"));
  const mainCheckout = path.join(tempRoot, "main-checkout");
  const worktree = path.join(tempRoot, "linked-worktree");
  await mkdir(mainCheckout, { recursive: true });
  await mkdir(worktree, { recursive: true });

  try {
    const mainResult = await ensureWorktreeDeps({
      repoRoot: mainCheckout,
      resolveMainCheckout: async () => mainCheckout,
    });
    assert.equal(mainResult.linked, false);
    assert.equal(mainResult.reason, "main-checkout");

    const missingResult = await ensureWorktreeDeps({
      repoRoot: worktree,
      resolveMainCheckout: async () => mainCheckout,
    });
    assert.equal(missingResult.linked, false);
    assert.equal(missingResult.reason, "main-node-modules-missing");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
