import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { stageSite } from "../tools/stage-site.mjs";
import { crawlSiteAssets, startStaticServer } from "./helpers/static-server.mjs";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const stageScriptPath = path.join(rootDir, "tools", "stage-site.mjs");
const workflowPath = path.join(rootDir, ".github", "workflows", "deploy.yml");
const FORBIDDEN_DEV_ENTRIES = [
  "tests",
  "docs",
  ".github",
  "tools",
  "package.json",
  "package-lock.json",
  "node_modules",
];

test("staging CLI produces a servable site at root and repository subpath without non-site files", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-stage-"));
  const outDir = path.join(tempRoot, "_site");

  try {
    await execFileAsync(process.execPath, [stageScriptPath, outDir], { cwd: rootDir });

    const stagedEntries = await readdir(outDir);
    const forbiddenEntries = [
      "README.md",
      "AGENTS.md",
      "GLOSSARY.md",
      ...FORBIDDEN_DEV_ENTRIES,
    ];
    for (const forbidden of forbiddenEntries) {
      assert.ok(
        !stagedEntries.includes(forbidden),
        `expected staged output to exclude ${forbidden}`
      );
    }

    for (const basePrefix of ["/", "/MyWebsite/"]) {
      const server = await startStaticServer({ rootDir: outDir, basePrefix });
      try {
        const { localRefs } = await crawlSiteAssets(server.baseUrl, { basePrefix });
        assert.ok(
          localRefs.length >= 4,
          `expected favicon, stylesheets, script, and portrait references under ${basePrefix}`
        );

        const demoCrawl = await crawlSiteAssets(server.baseUrl, {
          entry: "projects/budgetapp/",
          basePrefix,
        });
        assert.ok(
          demoCrawl.localRefs.length >= 4,
          `expected BudgetApp Project Demo to reference local stylesheets, script, favicon, and Poster back-link under ${basePrefix}`
        );

        for (const excluded of [
          "README.md",
          ...FORBIDDEN_DEV_ENTRIES,
          "tests/static-deployment.test.mjs",
          "tools/stage-site.mjs",
          "docs/adr/0001-static-html-featured-projects.md",
          ".github/workflows/deploy.yml",
          "node_modules/placeholder/index.js",
        ]) {
          const res = await fetch(new URL(excluded, server.baseUrl));
          assert.equal(
            res.status,
            404,
            `expected ${excluded} to be excluded under ${basePrefix} (HTTP 404)`
          );
        }
      } finally {
        await server.close();
      }
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("GitHub Pages workflow delegates staging to the shared staging module", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.ok(
    workflow.includes("node tools/stage-site.mjs"),
    "expected deploy workflow to invoke node tools/stage-site.mjs"
  );
  assert.doesNotMatch(
    workflow,
    /^\s*cp\s+/m,
    "expected deploy workflow not to duplicate an inline cp staging list"
  );
  assert.ok(
    workflow.includes("ASSET_VERSION:"),
    "expected deploy workflow to pass ASSET_VERSION for cache-busting"
  );
});

test("stageSite appends truncated assetVersion query strings to local CSS and JS references when provided", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-stage-version-"));
  const outDir = path.join(tempRoot, "_site");

  try {
    await execFileAsync(process.execPath, [stageScriptPath, outDir], {
      cwd: rootDir,
      env: { ...process.env, ASSET_VERSION: "abcdef1234567890" },
    });

    const stagedHtml = await readFile(path.join(outDir, "index.html"), "utf8");
    assert.match(
      stagedHtml,
      /href="styles\/tokens\.css\?v=abcdef12"/,
      "expected stylesheet href to be stamped with 8-char ASSET_VERSION"
    );
    assert.match(
      stagedHtml,
      /href="styles\/main\.css\?v=abcdef12"/,
      "expected main stylesheet href to be stamped with 8-char ASSET_VERSION"
    );
    assert.match(
      stagedHtml,
      /src="scripts\/main\.js\?v=abcdef12"/,
      "expected script src to be stamped with 8-char ASSET_VERSION"
    );

    const stagedDemoHtml = await readFile(
      path.join(outDir, "projects", "budgetapp", "index.html"),
      "utf8"
    );
    assert.match(
      stagedDemoHtml,
      /href="\.\/assets\/[^"?]+\.css\?v=abcdef12"/,
      "expected Project Demo bundled stylesheet to be stamped with 8-char ASSET_VERSION"
    );
    assert.match(
      stagedDemoHtml,
      /src="\.\/assets\/[^"?]+\.js\?v=abcdef12"/,
      "expected Project Demo bundled entry script to be stamped with 8-char ASSET_VERSION"
    );
    const unstampedLocalCodeRefs = [
      ...stagedDemoHtml.matchAll(
        /\b(?:href|src)="((?!https?:|\/\/|data:|\/)[^"?]+\.(?:css|js))"/gi
      ),
    ].map((match) => match[1]);
    assert.deepEqual(
      unstampedLocalCodeRefs,
      [],
      "expected every relative CSS/JS reference in Project Demo index.html to be version-stamped"
    );

    for (const basePrefix of ["/", "/MyWebsite/"]) {
      const server = await startStaticServer({ rootDir: outDir, basePrefix });
      try {
        await crawlSiteAssets(server.baseUrl, {
          entry: "projects/budgetapp/",
          basePrefix,
        });
      } finally {
        await server.close();
      }
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("stageSite excludes package manifests, dependencies, and dev tooling even when present in sourceDir, and cleans stale output", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "website-stage-fixture-"));
  const sourceDir = path.join(tempRoot, "repo");
  const outDir = path.join(tempRoot, "_site");

  try {
    // Minimal site artifacts
    await mkdir(path.join(sourceDir, "styles"), { recursive: true });
    await mkdir(path.join(sourceDir, "scripts"), { recursive: true });
    await mkdir(path.join(sourceDir, "assets"), { recursive: true });
    await mkdir(path.join(sourceDir, "projects", "budgetapp"), { recursive: true });
    await writeFile(path.join(sourceDir, "index.html"), "<!doctype html><title>Site</title>");
    await writeFile(path.join(sourceDir, "styles", "main.css"), "body {}");
    await writeFile(path.join(sourceDir, "scripts", "main.js"), "export {};");
    await writeFile(path.join(sourceDir, "assets", "icon.svg"), "<svg></svg>");
    await writeFile(
      path.join(sourceDir, "projects", "budgetapp", "index.html"),
      "<!doctype html><title>Demo</title>"
    );

    // Non-site and dev-tooling files that must never be published
    await mkdir(path.join(sourceDir, "tests"), { recursive: true });
    await mkdir(path.join(sourceDir, "docs"), { recursive: true });
    await mkdir(path.join(sourceDir, ".github", "workflows"), { recursive: true });
    await mkdir(path.join(sourceDir, "tools"), { recursive: true });
    await mkdir(path.join(sourceDir, "node_modules", "playwright"), { recursive: true });
    await writeFile(path.join(sourceDir, "package.json"), '{"name":"dev"}');
    await writeFile(path.join(sourceDir, "package-lock.json"), '{"lockfileVersion":3}');
    await writeFile(path.join(sourceDir, "tests", "suite.test.mjs"), "");
    await writeFile(path.join(sourceDir, "docs", "notes.md"), "");
    await writeFile(path.join(sourceDir, ".github", "workflows", "deploy.yml"), "");
    await writeFile(path.join(sourceDir, "tools", "stage-site.mjs"), "");
    await writeFile(path.join(sourceDir, "node_modules", "playwright", "index.js"), "");

    // Pre-existing stale artifact in output directory
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, "stale.txt"), "old");

    await stageSite({ sourceDir, outDir });

    const stagedEntries = await readdir(outDir);
    assert.ok(stagedEntries.includes("index.html"), "expected staged output to include index.html");
    assert.ok(stagedEntries.includes("projects"), "expected staged output to include projects");
    for (const forbidden of [...FORBIDDEN_DEV_ENTRIES, "stale.txt"]) {
      assert.ok(
        !stagedEntries.includes(forbidden),
        `expected staged output to exclude ${forbidden}`
      );
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});


