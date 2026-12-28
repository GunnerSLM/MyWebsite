import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { crawlSiteAssets, startStaticServer } from "./helpers/static-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("index.html defines semantic landmarks, heading hierarchy, and editorial fonts", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  assert.match(html, /<!DOCTYPE html>/i, "expected HTML5 doctype");
  assert.match(html, /<main\b[^>]*>[\s\S]*<\/main>/i, "expected <main> landmark");
  assert.match(html, /<footer\b[^>]*>[\s\S]*<\/footer>/i, "expected <footer> landmark");
  assert.match(html, /<nav\b[^>]*>[\s\S]*<\/nav>/i, "expected <nav> landmark for contact links");

  assert.match(html, /<h1\b[^>]*>\s*Gunner\s*<\/h1>/i, "expected <h1> displaying Gunner");
  assert.match(html, /<h2\b[^>]*>\s*About\s*<\/h2>/i, "expected <h2> displaying About");

  assert.match(html, /fonts\.googleapis\.com/i, "expected Google Fonts stylesheet");
  assert.match(html, /Instrument\+Serif/, "expected Instrument Serif font");
  assert.match(html, /Plus\+Jakarta\+Sans/, "expected Plus Jakarta Sans font");
  assert.match(html, /display=swap/, "expected display=swap for font loading");
});

test("portrait placeholder is a swappable relative SVG asset with accessible alt text", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  const imgMatch = html.match(/<img\b[^>]*src="([^"]*portrait\.svg)"[^>]*>/i);
  assert.ok(imgMatch, "expected portrait <img> referencing portrait.svg");

  const portraitSrc = imgMatch[1];
  assert.ok(!portraitSrc.startsWith("/"), "portrait src must be relative, not root-absolute");
  assert.match(imgMatch[0], /alt="[^"\s][^"]*"/i, "portrait <img> must have descriptive alt text");

  const svg = await readFile(path.join(rootDir, portraitSrc), "utf8");
  assert.match(svg, /<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/i, "portrait asset must be valid SVG");
});

test("contact bar includes direct inline clickable GitHub and placeholder email links", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  const footerMatch = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
  assert.ok(footerMatch, "expected <footer> contact bar");

  const footerHtml = footerMatch[1];
  assert.match(
    footerHtml,
    /<a\b[^>]*href="https:\/\/github\.com\/GunnerSLM"[^>]*>[\s\S]*?GitHub[\s\S]*?<\/a>/i,
    "expected clickable GitHub link pointing to https://github.com/GunnerSLM"
  );
  assert.match(
    footerHtml,
    /<a\b[^>]*href="mailto:[^"]+@[^"]+"[^>]*>[\s\S]*?<\/a>/i,
    "expected clickable placeholder email link"
  );
});

test("shared editorial design tokens define palette, typography, spacing, and lock against OS dark mode", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");
  assert.match(
    html,
    /<link\b[^>]*rel="stylesheet"[^>]*href="styles\/tokens\.css"[^>]*>/i,
    "expected index.html to link styles/tokens.css via relative path"
  );

  const tokensCss = await readFile(path.join(rootDir, "styles/tokens.css"), "utf8");
  assert.match(tokensCss, /:root\s*\{/, "expected :root token block");
  assert.match(tokensCss, /color-scheme:\s*light\s*;/i, "expected color-scheme: light lock");
  assert.doesNotMatch(
    tokensCss,
    /prefers-color-scheme\s*:\s*dark/i,
    "palette must not invert under OS dark mode"
  );

  const requiredTokens = [
    "--color-canvas",
    "--color-ink",
    "--color-about-bg",
    "--color-about-text",
    "--color-contact-bg",
    "--color-contact-text",
    "--color-frame-accent",
    "--font-display",
    "--font-sans",
    "--space-md",
    "--space-lg",
  ];
  for (const token of requiredTokens) {
    assert.match(
      tokensCss,
      new RegExp(`${token}\\s*:`),
      `expected design token ${token} in styles/tokens.css`
    );
  }

  assert.match(tokensCss, /--font-display:[^;]*Instrument Serif[^;]*serif/i);
  assert.match(tokensCss, /--font-sans:[^;]*Plus Jakarta Sans[^;]*sans-serif/i);

  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");
  const combinedCss = `${tokensCss}\n${mainCss}`;
  const declaredTokens = [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]);
  assert.ok(declaredTokens.length > 0, "expected custom properties declared in styles/tokens.css");
  for (const token of declaredTokens) {
    assert.ok(
      combinedCss.includes(`var(${token})`),
      `expected declared token ${token} in styles/tokens.css to be referenced (avoid unused speculative tokens)`
    );
  }
});

test("desktop layout styles all four geometric zones in a 100dvh composition using tokens", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");
  assert.match(
    html,
    /<link\b[^>]*rel="stylesheet"[^>]*href="styles\/main\.css"[^>]*>/i,
    "expected index.html to link styles/main.css via relative path"
  );

  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");
  assert.match(mainCss, /min-height:\s*100dvh\s*;/, "expected min-height: 100dvh");
  assert.doesNotMatch(
    mainCss,
    /prefers-color-scheme\s*:\s*dark/i,
    "layout stylesheet must not invert under OS dark mode"
  );
  assert.doesNotMatch(
    mainCss,
    /#[0-9a-f]{3,8}\b/i,
    "styles/main.css should reference shared color tokens instead of hardcoded hex values"
  );
  assert.doesNotMatch(
    mainCss,
    /\bclamp\s*\(/i,
    "styles/main.css should define fluid clamp() spacing and sizing in styles/tokens.css"
  );

  for (const selector of [".zone-hero", ".zone-portrait", ".zone-about", ".zone-contact"]) {
    assert.ok(mainCss.includes(selector), `expected layout rule for ${selector}`);
  }

  const portraitBlock = mainCss.match(/\.zone-portrait\s*\{[\s\S]*?\}/);
  assert.ok(portraitBlock, "expected .zone-portrait rule block");
  assert.match(portraitBlock[0], /border-left\s*:/, "portrait frame must have left border");
  assert.match(portraitBlock[0], /border-bottom\s*:/, "portrait frame must have bottom border");
  assert.match(portraitBlock[0], /border-top\s*:\s*0\b/, "portrait frame must have no top border");
  assert.match(portraitBlock[0], /border-right\s*:\s*0\b/, "portrait frame must have no right border");

  assert.match(
    mainCss,
    /\.zone-about[\s\S]*?clip-path\s*:\s*polygon\(/,
    "expected diagonal polygon clip-path on About wedge"
  );
});

test("all relative assets load with HTTP 200 at root and under a repository subpath", async () => {
  for (const prefix of ["/", "/MyWebsite/"]) {
    const server = await startStaticServer({ rootDir, basePrefix: prefix });
    try {
      const { localRefs } = await crawlSiteAssets(server.baseUrl, {
        entry: "index.html",
        basePrefix: prefix,
      });
      assert.ok(localRefs.length >= 3, "expected stylesheets and portrait SVG asset references");
    } finally {
      await server.close();
    }
  }
});
