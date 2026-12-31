import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { syncBudgetAppDemo } from "../tools/sync-budgetapp-demo.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRootDir = path.resolve(__dirname, "..");

async function writeFixtureFile(rootDir, relativePath, contents) {
  const fullPath = path.join(rootDir, relativePath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, contents, "utf8");
}

async function listRelativeFiles(rootDir, prefix = "") {
  const entries = await readdir(rootDir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listRelativeFiles(path.join(rootDir, entry.name), rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files.sort();
}

test("syncBudgetAppDemo triggers build and mirrors compiled client/dist files into target directory", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-budgetapp-"));
  const upstreamDir = path.join(tempRoot, "budgetapp");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");
  await mkdir(upstreamDir, { recursive: true });

  const buildCalls = [];

  try {
    await syncBudgetAppDemo({
      upstreamDir,
      targetDir,
      runBuild: async (cwd) => {
        buildCalls.push(cwd);
        await writeFixtureFile(
          cwd,
          "client/dist/index.html",
          '<!doctype html><script type="module" src="./assets/index-abc123.js"></script>'
        );
        await writeFixtureFile(cwd, "client/dist/assets/index-abc123.js", "console.log('demo');");
        await writeFixtureFile(cwd, "client/dist/assets/index-abc123.css", "body { margin: 0; }");
        await writeFixtureFile(cwd, "client/dist/icons/icon.svg", "<svg></svg>");
      },
    });

    assert.deepEqual(buildCalls, [path.resolve(upstreamDir)]);
    assert.equal(
      await readFile(path.join(targetDir, "index.html"), "utf8"),
      '<!doctype html><script type="module" src="./assets/index-abc123.js"></script>'
    );
    assert.equal(
      await readFile(path.join(targetDir, "assets", "index-abc123.js"), "utf8"),
      "console.log('demo');"
    );
    assert.equal(
      await readFile(path.join(targetDir, "assets", "index-abc123.css"), "utf8"),
      "body { margin: 0; }"
    );
    assert.equal(
      await readFile(path.join(targetDir, "icons", "icon.svg"), "utf8"),
      "<svg></svg>"
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo prefers client/dist-demo when present over legacy client/dist", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-dist-demo-"));
  const upstreamDir = path.join(tempRoot, "budgetapp");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");
  await mkdir(upstreamDir, { recursive: true });

  try {
    await syncBudgetAppDemo({
      upstreamDir,
      targetDir,
      runBuild: async (cwd) => {
        await writeFixtureFile(cwd, "client/dist/index.html", "<!doctype html><title>Prod</title>");
        await writeFixtureFile(
          cwd,
          "client/dist-demo/index.html",
          "<!doctype html><title>Demo</title>"
        );
      },
    });

    assert.equal(
      await readFile(path.join(targetDir, "index.html"), "utf8"),
      "<!doctype html><title>Demo</title>"
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo resolves upstream directory from BUDGETAPP_DIR and falls back to sibling ../budgetapp", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-resolve-"));
  const repoRoot = path.join(tempRoot, "MyWebsite");
  const siblingUpstream = path.join(tempRoot, "budgetapp");
  const customUpstream = path.join(tempRoot, "custom-checkout");
  const targetDir = path.join(repoRoot, "projects", "budgetapp");

  await mkdir(repoRoot, { recursive: true });
  await mkdir(siblingUpstream, { recursive: true });
  await mkdir(customUpstream, { recursive: true });

  const buildCalls = [];
  const fakeBuild = async (cwd) => {
    buildCalls.push(cwd);
    await writeFixtureFile(cwd, "client/dist/index.html", "<!doctype html><title>Demo</title>");
  };

  try {
    await syncBudgetAppDemo({
      repoRoot,
      targetDir,
      env: { BUDGETAPP_DIR: customUpstream },
      runBuild: fakeBuild,
    });

    await syncBudgetAppDemo({
      repoRoot,
      targetDir,
      env: { BUDGETAPP_DIR: "   " },
      runBuild: fakeBuild,
    });

    assert.deepEqual(buildCalls, [
      path.resolve(customUpstream),
      path.resolve(siblingUpstream),
    ]);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo falls back to ../budgetapp next to main checkout when run from a linked worktree", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-worktree-"));
  const mainCheckout = path.join(tempRoot, "projects", "website");
  const mainSiblingUpstream = path.join(tempRoot, "projects", "budgetapp");
  const linkedWorktree = path.join(tempRoot, "worktrees", "ticket-branch");
  const targetDir = path.join(linkedWorktree, "projects", "budgetapp");

  await mkdir(mainCheckout, { recursive: true });
  await mkdir(mainSiblingUpstream, { recursive: true });
  await mkdir(linkedWorktree, { recursive: true });

  const buildCalls = [];

  try {
    await syncBudgetAppDemo({
      repoRoot: linkedWorktree,
      targetDir,
      env: {},
      resolveMainCheckout: async () => mainCheckout,
      runBuild: async (cwd) => {
        buildCalls.push(cwd);
        await writeFixtureFile(cwd, "client/dist/index.html", "<!doctype html><title>Demo</title>");
      },
    });

    assert.deepEqual(buildCalls, [path.resolve(mainSiblingUpstream)]);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo removes stale files and excludes sw.js and manifest.webmanifest", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-clean-"));
  const upstreamDir = path.join(tempRoot, "budgetapp");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");

  await mkdir(upstreamDir, { recursive: true });
  await writeFixtureFile(targetDir, "tokens.css", ":root {}");
  await writeFixtureFile(targetDir, "styles.css", "body {}");
  await writeFixtureFile(targetDir, "app.js", "console.log('old');");
  await writeFixtureFile(targetDir, "assets/index-oldhash.js", "old");
  await writeFixtureFile(targetDir, "legacy-dir/stale.txt", "stale");

  try {
    await syncBudgetAppDemo({
      upstreamDir,
      targetDir,
      runBuild: async (cwd) => {
        await writeFixtureFile(cwd, "client/dist/index.html", "<!doctype html><div id='root'></div>");
        await writeFixtureFile(cwd, "client/dist/assets/index-newhash.js", "new");
        await writeFixtureFile(cwd, "client/dist/icons/icon.svg", "<svg/>");
        await writeFixtureFile(cwd, "client/dist/sw.js", "self.addEventListener('fetch', () => {});");
        await writeFixtureFile(cwd, "client/dist/manifest.webmanifest", '{"name":"BudgetApp"}');
      },
    });

    const mirroredFiles = await listRelativeFiles(targetDir);
    assert.deepEqual(mirroredFiles, [
      "assets/index-newhash.js",
      "icons/icon.svg",
      "index.html",
    ]);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo fails with an actionable error when upstream directory is missing without corrupting target", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-missing-upstream-"));
  const missingUpstream = path.join(tempRoot, "does-not-exist");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");

  await writeFixtureFile(targetDir, "index.html", "<!doctype html><title>Existing Demo</title>");
  await writeFixtureFile(targetDir, "app.js", "console.log('keep-me');");

  let buildCalled = false;

  try {
    await assert.rejects(
      () =>
        syncBudgetAppDemo({
          upstreamDir: missingUpstream,
          targetDir,
          runBuild: async () => {
            buildCalled = true;
          },
        }),
      (err) => {
        assert.match(err.message, /upstream/i);
        assert.match(err.message, /BUDGETAPP_DIR/);
        assert.ok(err.message.includes(path.resolve(missingUpstream)));
        return true;
      }
    );

    assert.equal(buildCalled, false);
    assert.deepEqual(await listRelativeFiles(targetDir), ["app.js", "index.html"]);
    assert.equal(
      await readFile(path.join(targetDir, "index.html"), "utf8"),
      "<!doctype html><title>Existing Demo</title>"
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo fails with an actionable error when compiled build output or index.html is missing without corrupting target", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-missing-dist-"));
  const upstreamDir = path.join(tempRoot, "budgetapp");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");

  await mkdir(upstreamDir, { recursive: true });
  await writeFixtureFile(targetDir, "index.html", "<!doctype html><title>Keep Intact</title>");
  await writeFixtureFile(targetDir, "styles.css", "body { color: black; }");

  try {
    await assert.rejects(
      () =>
        syncBudgetAppDemo({
          upstreamDir,
          targetDir,
          runBuild: async () => {},
        }),
      (err) => {
        assert.match(err.message, /compiled.*output|build output/i);
        assert.ok(err.message.includes(path.join(path.resolve(upstreamDir), "client", "dist")));
        return true;
      }
    );

    assert.deepEqual(await listRelativeFiles(targetDir), ["index.html", "styles.css"]);

    await assert.rejects(
      () =>
        syncBudgetAppDemo({
          upstreamDir,
          targetDir,
          runBuild: async (cwd) => {
            await writeFixtureFile(cwd, "client/dist/assets/index-123.js", "console.log(1);");
          },
        }),
      (err) => {
        assert.match(err.message, /index\.html/i);
        return true;
      }
    );

    assert.deepEqual(await listRelativeFiles(targetDir), ["index.html", "styles.css"]);
    assert.equal(
      await readFile(path.join(targetDir, "index.html"), "utf8"),
      "<!doctype html><title>Keep Intact</title>"
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncBudgetAppDemo preserves existing target directory when the upstream build fails", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-sync-build-fail-"));
  const upstreamDir = path.join(tempRoot, "budgetapp");
  const targetDir = path.join(tempRoot, "website", "projects", "budgetapp");

  await mkdir(upstreamDir, { recursive: true });
  await writeFixtureFile(targetDir, "index.html", "<!doctype html><title>Previous Demo</title>");

  try {
    await assert.rejects(
      () =>
        syncBudgetAppDemo({
          upstreamDir,
          targetDir,
          runBuild: async () => {
            throw new Error("vite build exited with code 1");
          },
        }),
      /vite build exited with code 1/
    );

    assert.equal(
      await readFile(path.join(targetDir, "index.html"), "utf8"),
      "<!doctype html><title>Previous Demo</title>"
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("package.json wires sync:budgetapp-demo to the CLI which exits non-zero with a clear error when BUDGETAPP_DIR is missing", async () => {
  const pkg = JSON.parse(await readFile(path.join(repoRootDir, "package.json"), "utf8"));
  assert.equal(pkg.scripts["sync:budgetapp-demo"], "node tools/sync-budgetapp-demo.mjs");

  const missingDir = path.join(os.tmpdir(), `missing-budgetapp-${process.pid}-${Date.now()}`);
  await assert.rejects(
    () =>
      execFileAsync(process.execPath, [path.join(repoRootDir, "tools", "sync-budgetapp-demo.mjs")], {
        cwd: repoRootDir,
        env: { ...process.env, BUDGETAPP_DIR: missingDir },
      }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /BUDGETAPP_DIR/);
      assert.ok(err.stderr.includes(missingDir));
      return true;
    }
  );
});
