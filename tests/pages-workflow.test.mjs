import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const workflowPath = path.join(rootDir, ".github", "workflows", "deploy.yml");

test("GitHub Pages workflow triggers on pushes to main and manual workflow_dispatch", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /^on:\s*$/m, "expected top-level on: trigger block");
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

test("GitHub Pages workflow uses official Pages actions and uploads the static site root", async () => {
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

  const uploadDir = path.resolve(rootDir, uploadPathMatch[1]);
  assert.equal(uploadDir, rootDir, "expected artifact upload path to resolve to static site root");
});

test("uploaded artifact resolves all site assets and styles under the /website/ repository subpath", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const uploadPathMatch = workflow.match(
    /uses:\s*actions\/upload-pages-artifact@v\d+\s*\n[ \t]+with:\s*\n[ \t]+path:\s*["']?([^\s"']+)["']?/m
  );
  assert.ok(uploadPathMatch, "expected upload-pages-artifact path");

  const artifactRoot = path.resolve(rootDir, uploadPathMatch[1]);
  const subpath = "/website/";
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
  };

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (!pathname.startsWith(subpath)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const relPath = pathname.slice(subpath.length) || "index.html";
    const filePath = path.resolve(artifactRoot, relPath);
    if (!filePath.startsWith(artifactRoot)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      const data = await readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const siteBaseUrl = `http://127.0.0.1:${port}${subpath}`;

  try {
    const indexRes = await fetch(siteBaseUrl);
    assert.equal(indexRes.status, 200, `expected HTTP 200 for ${siteBaseUrl}`);
    const html = await indexRes.text();

    const localRefs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)]
      .map((m) => m[1])
      .filter((ref) => !/^(?:https?:|mailto:|data:|#)/i.test(ref));

    assert.ok(localRefs.length >= 4, "expected favicon, stylesheets, and portrait image references");

    for (const ref of localRefs) {
      assert.ok(
        !ref.startsWith("/"),
        `asset reference "${ref}" must be relative to work under ${subpath}`
      );
      const assetUrl = new URL(ref, siteBaseUrl);
      assert.ok(
        assetUrl.pathname.startsWith(subpath),
        `expected ${ref} to resolve within ${subpath}, got ${assetUrl.pathname}`
      );

      const assetRes = await fetch(assetUrl);
      assert.equal(assetRes.status, 200, `expected HTTP 200 for ${assetUrl.href}`);
      const body = await assetRes.text();
      assert.ok(body.trim().length > 0, `expected non-empty body for ${assetUrl.href}`);

      if (ref.endsWith(".css")) {
        const cssUrls = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)]
          .map((m) => m[1].trim())
          .filter((u) => !/^(?:https?:|data:|#)/i.test(u));

        for (const cssRef of cssUrls) {
          assert.ok(
            !cssRef.startsWith("/"),
            `CSS url(${cssRef}) in ${ref} must be relative to work under ${subpath}`
          );
          const resolvedCssAsset = new URL(cssRef, assetUrl);
          assert.ok(
            resolvedCssAsset.pathname.startsWith(subpath),
            `expected CSS url(${cssRef}) to resolve within ${subpath}`
          );
          const cssAssetRes = await fetch(resolvedCssAsset);
          assert.equal(
            cssAssetRes.status,
            200,
            `expected HTTP 200 for CSS asset ${resolvedCssAsset.href}`
          );
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
