import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { crawlSiteAssets, startStaticServer } from "./helpers/static-server.mjs";
import { extractRule } from "./helpers/css-rules.mjs";

function relativeLuminance(hex) {
  const normalized = hex.replace(/^#/, "");
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("index.html defines semantic landmarks, heading hierarchy, and editorial fonts", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  assert.match(html, /<!DOCTYPE html>/i, "expected HTML5 doctype");
  assert.match(html, /<main\b[^>]*>[\s\S]*<\/main>/i, "expected <main> landmark");
  assert.match(html, /<footer\b[^>]*>[\s\S]*<\/footer>/i, "expected <footer> landmark");
  assert.match(html, /<nav\b[^>]*>[\s\S]*<\/nav>/i, "expected <nav> landmark for contact links");

  assert.match(html, /<h1\b[^>]*>\s*Gunner\s*<\/h1>/i, "expected <h1> displaying Gunner");
  assert.match(html, /<h2\b[^>]*>\s*Featured Projects\s*<\/h2>/i, "expected <h2> displaying Featured Projects");
  assert.match(html, /<h2\b[^>]*>\s*About\s*<\/h2>/i, "expected <h2> displaying About");

  const nameplateMatch = html.match(/<section\b[^>]*class="[^"]*\bzone-nameplate\b[^"]*"[^>]*>([\s\S]*?)<\/section>/i);
  assert.ok(nameplateMatch, "expected framed Nameplate section (.zone-nameplate)");
  assert.doesNotMatch(html, /\bzone-hero\b/, "legacy .zone-hero should be replaced by .zone-nameplate");
  assert.match(nameplateMatch[1], /<h1\b[^>]*>\s*Gunner\s*<\/h1>/i, "expected Nameplate to contain primary <h1>");
  const roleMatch = nameplateMatch[1].match(/<p\b[^>]*class="[^"]*\bnameplate-role\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  assert.ok(roleMatch, "expected Nameplate to display a concise role subtitle (.nameplate-role)");
  const roleText = roleMatch[1].trim();
  assert.ok(roleText.length > 0 && roleText.split(/\s+/).length <= 5, `expected concise role subtitle, got "${roleText}"`);

  const aboutMatch = html.match(/<section\b[^>]*class="[^"]*\bzone-about\b[^"]*"[^>]*>([\s\S]*?)<\/section>/i);
  assert.ok(aboutMatch, "expected About section (.zone-about)");
  assert.match(
    aboutMatch[1],
    /crafting calm, durable interfaces/i,
    "expected longer introductory copy to live in About rather than Nameplate"
  );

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

test("Featured Projects renders three static semantic Project links with two-part anatomy and safe external attributes", async () => {
  const html = await readFile(path.join(rootDir, "index.html"), "utf8");

  const projectsMatch = html.match(
    /<section\b[^>]*class="[^"]*\bzone-projects\b[^"]*"[^>]*>([\s\S]*?)<\/section>/i
  );
  assert.ok(projectsMatch, "expected Featured Projects section (.zone-projects)");

  const projectsHtml = projectsMatch[1];
  const items = [...projectsHtml.matchAll(/<li\b[^>]*class="[^"]*\bproject-item\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi)];
  assert.equal(items.length, 3, "expected exactly three static Project items in Featured Projects");

  for (const [index, [, itemHtml]] of items.entries()) {
    const anchors = [...itemHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    assert.equal(
      anchors.length,
      1,
      `Project ${index + 1} must act as a single clickable <a> link`
    );

    const [, anchorAttrs, anchorBody] = anchors[0];
    assert.match(
      anchorAttrs,
      /href="https:\/\/github\.com\/GunnerSLM"/i,
      `Project ${index + 1} must link to https://github.com/GunnerSLM`
    );
    assert.match(
      anchorAttrs,
      /target="_blank"/i,
      `Project ${index + 1} must open in a new tab`
    );
    assert.match(
      anchorAttrs,
      /rel="[^"]*\bnoopener\b[^"]*\bnoreferrer\b[^"]*"/i,
      `Project ${index + 1} must include safe external-link rel="noopener noreferrer"`
    );

    assert.match(
      anchorBody,
      /class="[^"]*\bproject-header\b[^"]*"/i,
      `Project ${index + 1} must include a title header band (.project-header)`
    );
    assert.match(
      anchorBody,
      /<h3\b[^>]*class="[^"]*\bproject-title\b[^"]*"[^>]*>[\s\S]+?<\/h3>/i,
      `Project ${index + 1} must include a semantic <h3> title (.project-title)`
    );
    assert.match(
      anchorBody,
      /class="[^"]*\bproject-external-cue\b[^"]*"[^>]*aria-hidden="true"/i,
      `Project ${index + 1} must include a decorative external-link cue (.project-external-cue)`
    );
    const descMatch = anchorBody.match(
      /<p\b[^>]*class="[^"]*\bproject-description\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i
    );
    assert.ok(descMatch, `Project ${index + 1} must include a concise description (.project-description)`);
    assert.ok(
      descMatch[1].trim().length >= 30,
      `Project ${index + 1} description should be a concise multi-line placeholder`
    );
  }

  assert.doesNotMatch(
    html,
    /scripts\/projects\.js/i,
    "Featured Projects must be authored as static HTML without a JS data module (ADR-0001)"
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
    "--color-project-bg",
    "--color-project-accent",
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

  const hexTokens = Object.fromEntries(
    [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]])
  );
  const contrastPairs = [
    ["--color-ink", "--color-canvas", 4.5],
    ["--color-ink-muted", "--color-canvas", 4.5],
    ["--color-ink", "--color-project-bg", 4.5],
    ["--color-ink-muted", "--color-project-bg", 4.5],
    ["--color-project-accent", "--color-project-bg", 4.5],
    ["--color-project-accent", "--color-canvas", 4.5],
    ["--color-about-text", "--color-about-bg", 4.5],
    ["--color-about-muted", "--color-about-bg", 4.5],
    ["--color-contact-text", "--color-contact-bg", 4.5],
    ["--color-contact-hover", "--color-contact-bg", 4.5],
    ["--color-focus-ring", "--color-contact-bg", 3.0],
  ];
  for (const [fgToken, bgToken, minRatio] of contrastPairs) {
    const fgHex = hexTokens[fgToken];
    const bgHex = hexTokens[bgToken];
    assert.ok(fgHex && bgHex, `expected hex tokens for ${fgToken} and ${bgToken}`);
    const ratio = contrastRatio(fgHex, bgHex);
    assert.ok(
      ratio >= minRatio,
      `expected ${fgToken} (${fgHex}) on ${bgToken} (${bgHex}) to achieve >= ${minRatio}:1 WCAG AA contrast, got ${ratio.toFixed(2)}:1`
    );
  }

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

test("desktop layout styles all five geometric zones in a 100dvh composition using tokens", async () => {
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

  for (const selector of [
    ".zone-nameplate",
    ".zone-portrait",
    ".zone-projects",
    ".zone-about",
    ".zone-contact",
  ]) {
    assert.ok(mainCss.includes(selector), `expected layout rule for ${selector}`);
  }
  assert.doesNotMatch(mainCss, /\.zone-hero\b/, "legacy .zone-hero rules should be replaced by .zone-nameplate");

  const nameplateRule = extractRule(mainCss, ".zone-nameplate");
  assert.ok(nameplateRule, "expected .zone-nameplate rule block");
  assert.match(nameplateRule, /justify-self\s*:\s*start\b/, "Nameplate must sit flush to the left edge");
  assert.match(nameplateRule, /align-self\s*:\s*start\b/, "Nameplate must sit flush to the top edge");
  assert.match(nameplateRule, /border-top\s*:\s*0\b/, "Nameplate frame must have no top border");
  assert.match(nameplateRule, /border-left\s*:\s*0\b/, "Nameplate frame must have no left border");
  assert.match(
    nameplateRule,
    /border-right\s*:[^;]*var\(--color-ink\)/,
    "Nameplate frame must have right border in primary ink color"
  );
  assert.match(
    nameplateRule,
    /border-bottom\s*:[^;]*var\(--color-ink\)/,
    "Nameplate frame must have bottom border in primary ink color"
  );

  const portraitRule = extractRule(mainCss, ".zone-portrait");
  assert.ok(portraitRule, "expected .zone-portrait rule block");
  assert.match(portraitRule, /grid-row\s*:\s*1\s*\/\s*3\b/, "Portrait should span rows 1-2 to share vertical space with Featured Projects");
  assert.match(portraitRule, /border-left\s*:/, "portrait frame must have left border");
  assert.match(portraitRule, /border-bottom\s*:/, "portrait frame must have bottom border");
  assert.match(portraitRule, /border-top\s*:\s*0\b/, "portrait frame must have no top border");
  assert.match(portraitRule, /border-right\s*:\s*0\b/, "portrait frame must have no right border");

  const projectsRule = extractRule(mainCss, ".zone-projects");
  assert.ok(projectsRule, "expected .zone-projects rule block");
  assert.match(projectsRule, /grid-row\s*:\s*2\b/, "Featured Projects must sit in row 2 below Nameplate and above About");

  const projectsListRule = extractRule(mainCss, ".projects-list");
  assert.ok(projectsListRule, "expected .projects-list rule block");
  assert.match(
    projectsListRule,
    /grid-template-columns\s*:\s*repeat\(\s*3\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)/,
    "Featured Projects must render as a three-column horizontal row on desktop"
  );

  const projectLinkRule = extractRule(mainCss, ".project-link");
  assert.ok(projectLinkRule, "expected .project-link rule block");
  assert.match(projectLinkRule, /border\s*:/, "Project link must have a crisp editorial border");

  const projectHeaderRule = extractRule(mainCss, ".project-header");
  assert.ok(projectHeaderRule, "expected .project-header rule block");
  assert.match(projectHeaderRule, /border-bottom\s*:/, "Project header must include a hairline horizontal divider");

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

test("ADRs in docs/adr/ avoid forbidden glossary synonyms", async () => {
  const glossary = await readFile(path.join(rootDir, "GLOSSARY.md"), "utf8");
  const avoidedTerms = [...glossary.matchAll(/^_Avoid_:\s*(.+)$/gm)]
    .flatMap((m) => m[1].split(","))
    .map((term) => term.trim())
    .filter(Boolean);
  assert.ok(avoidedTerms.length > 0, "expected _Avoid_ terms in GLOSSARY.md");

  const adrDir = path.join(rootDir, "docs", "adr");
  const adrFiles = (await readdir(adrDir)).filter((name) => name.endsWith(".md"));
  assert.ok(adrFiles.length > 0, "expected at least one ADR file in docs/adr/");

  for (const file of adrFiles) {
    const content = await readFile(path.join(adrDir, file), "utf8");
    for (const term of avoidedTerms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`\\b${escaped}s?\\b`, "i");
      assert.doesNotMatch(
        content,
        pattern,
        `ADR ${file} uses avoided glossary synonym "${term}" — use the canonical term from GLOSSARY.md`
      );
    }
  }
});
