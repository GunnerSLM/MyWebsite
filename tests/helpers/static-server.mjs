import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

export async function startStaticServer({ rootDir, basePrefix = "/" }) {
  const resolvedRoot = path.resolve(rootDir);
  const normalizedPrefix = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (!pathname.startsWith(normalizedPrefix)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const rawRelPath = pathname.slice(normalizedPrefix.length);
    const relPath =
      !rawRelPath || rawRelPath.endsWith("/") ? `${rawRelPath}index.html` : rawRelPath;
    const filePath = path.resolve(resolvedRoot, relPath);
    if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      const data = await readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}${normalizedPrefix}`,
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function crawlSiteAssets(baseUrl, { entry = "", basePrefix = "/" } = {}) {
  const normalizedPrefix = basePrefix.endsWith("/") ? basePrefix : `${basePrefix}/`;
  const entryUrl = new URL(entry, baseUrl);

  const pageRes = await fetch(entryUrl);
  assert.equal(pageRes.status, 200, `expected HTTP 200 for ${entryUrl.href}`);
  const html = await pageRes.text();

  const localRefs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)]
    .map((m) => m[1])
    .filter((ref) => !/^(?:https?:|mailto:|data:|#)/i.test(ref));

  for (const ref of localRefs) {
    assert.ok(
      !ref.startsWith("/"),
      `asset reference "${ref}" must be relative to work under ${normalizedPrefix}`
    );

    const assetUrl = new URL(ref, entryUrl);
    assert.ok(
      assetUrl.pathname.startsWith(normalizedPrefix),
      `expected ${ref} to resolve within ${normalizedPrefix}, got ${assetUrl.pathname}`
    );

    const assetRes = await fetch(assetUrl);
    assert.equal(assetRes.status, 200, `expected HTTP 200 for ${assetUrl.href}`);
    const body = await assetRes.text();
    assert.ok(body.trim().length > 0, `expected non-empty body for ${assetUrl.href}`);

    if (assetUrl.pathname.endsWith(".css")) {
      const cssUrls = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)]
        .map((m) => m[1].trim())
        .filter((u) => !/^(?:https?:|data:|#)/i.test(u));

      for (const cssRef of cssUrls) {
        assert.ok(
          !cssRef.startsWith("/"),
          `CSS url(${cssRef}) in ${ref} must be relative to work under ${normalizedPrefix}`
        );
        const resolvedCssAsset = new URL(cssRef, assetUrl);
        assert.ok(
          resolvedCssAsset.pathname.startsWith(normalizedPrefix),
          `expected CSS url(${cssRef}) to resolve within ${normalizedPrefix}`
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

  return { html, localRefs };
}
