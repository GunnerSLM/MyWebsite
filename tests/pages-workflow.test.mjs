import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { crawlSiteAssets, startStaticServer } from "./helpers/static-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const workflowPath = path.join(rootDir, ".github", "workflows", "deploy.yml");

test("GitHub Pages workflow triggers on pull requests, pushes to main, and manual workflow_dispatch", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /^on:\s*$/m, "expected top-level on: trigger block");
  assert.match(
    workflow,
    /^on:\s*\n(?:[ \t]+.*\n)*?[ \t]+pull_request:\s*\n[ \t]+branches:\s*\n(?:[ \t]+-\s*[^\n]+\n)*?[ \t]+-\s*["']?main["']?\s*$/m,
    "expected pull_request trigger targeting the main branch"
  );
  assert.match(
    workflow,
    /^on:\s*\n(?:[ \t]+.*\n)*?[ \t]+push:\s*\n[ \t]+branches:\s*\n(?:[ \t]+-\s*[^\n]+\n)*?[ \t]+-\s*["']?main["']?\s*$/m,
    "expected push trigger targeting the main branch"
  );
  assert.match(
    workflow,
    /^on:\s*\n(?:[ \t]+.*\n)*?[ \t]+workflow_dispatch:\s*$/m,
    "expected workflow_dispatch trigger for manual runs"
  );
});

test("GitHub Pages workflow runs the test suite before deploying and skips deploy on pull requests", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(
    workflow,
    /^[ \t]+test:\s*\n(?:(?:[ \t]+.*)?\n)*?[ \t]+run:\s*npm test\b/m,
    "expected a test job running npm test"
  );
  assert.match(
    workflow,
    /^[ \t]+deploy:\s*\n(?:[ \t]+.*\n)*?[ \t]+needs:\s*test\b/m,
    "expected deploy job to depend on test job (needs: test)"
  );
  assert.match(
    workflow,
    /^[ \t]+deploy:\s*\n(?:[ \t]+.*\n)*?[ \t]+if:\s*github\.event_name\s*!=\s*['"]pull_request['"]/m,
    "expected deploy job to skip execution on pull_request events"
  );
});

test("GitHub Pages workflow enforces least-privilege permissions and a Pages concurrency group", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  const permissionsBlockMatch = workflow.match(/^permissions:\s*\n((?:[ \t]+[^\n]+\n?)*)/m);
  assert.ok(permissionsBlockMatch, "expected top-level permissions block");

  const permissionEntries = permissionsBlockMatch[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => {
      const [key, value] = line.split(":").map((part) => part.trim());
      return [key, value];
    });

  assert.deepEqual(
    Object.fromEntries(permissionEntries),
    {
      contents: "read",
      pages: "write",
      "id-token": "write",
    },
    "expected exact least-privilege permissions (contents: read, pages: write, id-token: write)"
  );

  const concurrencyBlockMatch = workflow.match(/^concurrency:\s*\n((?:[ \t]+[^\n]+\n?)*)/m);
  assert.ok(concurrencyBlockMatch, "expected top-level concurrency block");

  const concurrencyEntries = Object.fromEntries(
    concurrencyBlockMatch[1]
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => {
        const idx = line.indexOf(":");
        return [line.slice(0, idx).trim(), line.slice(idx + 1).trim().replace(/^["']|["']$/g, "")];
      })
  );

  assert.equal(concurrencyEntries.group, "pages", "expected concurrency group to be 'pages'");
  assert.equal(
    concurrencyEntries["cancel-in-progress"],
    "true",
    "expected cancel-in-progress: true for overlapping runs"
  );
});

test("GitHub Pages workflow uses official Pages actions and stages only static site files into _site", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /^jobs:\s*$/m, "expected top-level jobs block");
  assert.match(
    workflow,
    /environment:\s*\n[ \t]+name:\s*github-pages\s*\n[ \t]+url:\s*\$\{\{\s*steps\.deployment\.outputs\.page_url\s*\}\}/m,
    "expected github-pages deployment environment wired to steps.deployment.outputs.page_url"
  );

  const usedActions = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
  const expectedPrefixes = [
    "actions/checkout@v",
    "actions/configure-pages@v",
    "actions/upload-pages-artifact@v",
    "actions/deploy-pages@v",
  ];

  let lastIndex = -1;
  for (const prefix of expectedPrefixes) {
    const idx = usedActions.findIndex((action) => action.startsWith(prefix));
    assert.ok(idx !== -1, `expected workflow to use official action starting with ${prefix}`);
    assert.ok(idx > lastIndex, `expected ${prefix} step to appear in deployment order`);
    lastIndex = idx;
  }

  assert.match(
    workflow,
    /id:\s*deployment\s*\n[ \t]+uses:\s*actions\/deploy-pages@v\d+/m,
    "expected deploy-pages step to have id: deployment"
  );

  const uploadPathMatch = workflow.match(
    /uses:\s*actions\/upload-pages-artifact@v\d+\s*\n[ \t]+with:\s*\n[ \t]+path:\s*["']?([^\s"']+)["']?/m
  );
  assert.ok(uploadPathMatch, "expected upload-pages-artifact step to configure with.path");
  assert.equal(
    uploadPathMatch[1],
    "_site",
    "expected artifact upload path to be '_site' rather than the entire repo root"
  );

  const stageStepIdx = workflow.indexOf("Stage static site");
  const uploadStepIdx = workflow.indexOf("actions/upload-pages-artifact@");
  assert.ok(stageStepIdx !== -1 && stageStepIdx < uploadStepIdx, "expected Stage static site step before upload");
  const stageBlock = workflow.slice(stageStepIdx, uploadStepIdx);
  for (const entry of ["index.html", "styles", "scripts", "assets"]) {
    assert.match(
      stageBlock,
      new RegExp(`\\b${entry.replace(".", "\\.")}\\b`),
      `expected staging step before upload to copy ${entry} into _site`
    );
  }
  assert.match(
    stageBlock,
    /\?v=\$\{v\}/,
    "expected staging step to stamp ?v= cache-busting query strings onto staged CSS/JS assets"
  );
  assert.doesNotMatch(
    stageBlock,
    /\b(?:tests|README\.md|package\.json|CODING_STANDARDS\.md)\b/,
    "staging step must not copy non-site repo files like tests/, package.json, or docs"
  );
});

test("staged _site artifact serves all site assets under /MyWebsite/ and excludes non-site repo files", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const uploadPathMatch = workflow.match(
    /uses:\s*actions\/upload-pages-artifact@v\d+\s*\n[ \t]+with:\s*\n[ \t]+path:\s*["']?([^\s"']+)["']?/m
  );
  assert.ok(uploadPathMatch, "expected upload-pages-artifact path");
  assert.equal(uploadPathMatch[1], "_site", "expected upload-pages-artifact path to be _site");

  const stagedDir = await mkdtemp(path.join(os.tmpdir(), "website-pages-site-"));
  const subpath = "/MyWebsite/";

  try {
    for (const entry of ["index.html", "styles", "scripts", "assets"]) {
      await cp(path.join(rootDir, entry), path.join(stagedDir, entry), { recursive: true });
    }

    const server = await startStaticServer({ rootDir: stagedDir, basePrefix: subpath });
    try {
      const { localRefs } = await crawlSiteAssets(server.baseUrl, { basePrefix: subpath });
      assert.ok(localRefs.length >= 4, "expected favicon, stylesheets, script, and portrait image references");

      for (const excluded of ["README.md", "package.json", "CODING_STANDARDS.md", "tests/landing-page.test.mjs"]) {
        const res = await fetch(new URL(excluded, server.baseUrl));
        assert.equal(res.status, 404, `expected non-site file ${excluded} to be excluded (HTTP 404)`);
      }
    } finally {
      await server.close();
    }
  } finally {
    await rm(stagedDir, { recursive: true, force: true });
  }
});
