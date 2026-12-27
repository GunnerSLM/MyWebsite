import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

/**
 * Extracts all top-level @media blocks as { query, body } pairs,
 * handling nested braces cleanly.
 */
function extractMediaBlocks(css) {
  const blocks = [];
  const mediaRe = /@media\s*([^{]+)\{/g;
  let match;
  while ((match = mediaRe.exec(css)) !== null) {
    const query = match[1].trim();
    const startIdx = match.index + match[0].length;
    let depth = 1;
    let i = startIdx;
    while (i < css.length && depth > 0) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") depth--;
      i++;
    }
    blocks.push({ query, body: css.slice(startIdx, i - 1) });
  }
  return blocks;
}

/**
 * Finds the first rule block matching a CSS selector inside a CSS fragment.
 */
function extractRule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`);
  const match = css.match(re);
  return match ? match[1] : null;
}

test("mobile breakpoint stacks sections vertically with angled About top edge and full-width Contact bar", async () => {
  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");
  const mediaBlocks = extractMediaBlocks(mainCss);

  const mobileBlock = mediaBlocks.find(({ query }) => {
    const maxW = query.match(/max-width\s*:\s*(\d+)px/i);
    if (!maxW) return false;
    const px = Number(maxW[1]);
    return px >= 600 && px <= 900 && !/min-width/i.test(query);
  });

  assert.ok(
    mobileBlock,
    "expected a mobile @media (max-width: ...) block covering 375px viewports"
  );

  const posterRule = extractRule(mobileBlock.body, ".poster");
  assert.ok(posterRule, "expected .poster rule inside mobile media query");
  assert.match(
    posterRule,
    /flex-direction\s*:\s*column|grid-template-columns\s*:\s*(?:minmax\(0,\s*1fr\)|1fr)/,
    "expected .poster to stack into a single vertical column on mobile"
  );

  const aboutRule = extractRule(mobileBlock.body, ".zone-about");
  assert.ok(aboutRule, "expected .zone-about rule inside mobile media query");
  assert.match(
    aboutRule,
    /clip-path\s*:\s*polygon\(/,
    "expected .zone-about to retain an angled top edge on mobile"
  );
  assert.match(
    aboutRule,
    /padding(?:-top)?\s*:/,
    "expected .zone-about to set top padding clearing the angled cut on mobile"
  );

  const contactRule = extractRule(mobileBlock.body, ".zone-contact");
  assert.ok(contactRule, "expected .zone-contact rule inside mobile media query");
  assert.match(
    contactRule,
    /clip-path\s*:\s*none/,
    "expected .zone-contact to drop the desktop diagonal wedge and span full width on mobile"
  );
  assert.match(
    contactRule,
    /width\s*:\s*100%/,
    "expected .zone-contact to explicitly span 100% width on mobile"
  );
});

test("contact links meet touch-target height and text prevents horizontal overflow on narrow screens", async () => {
  const [html, mainCss, tokensCss] = await Promise.all([
    readFile(path.join(rootDir, "index.html"), "utf8"),
    readFile(path.join(rootDir, "styles/main.css"), "utf8"),
    readFile(path.join(rootDir, "styles/tokens.css"), "utf8"),
  ]);

  // DOM reading order matches mobile vertical stack: hero -> portrait -> about -> contact
  const heroIdx = html.indexOf("zone-hero");
  const portraitIdx = html.indexOf("zone-portrait");
  const aboutIdx = html.indexOf("zone-about");
  const contactIdx = html.indexOf("zone-contact");
  assert.ok(
    heroIdx > -1 && heroIdx < portraitIdx && portraitIdx < aboutIdx && aboutIdx < contactIdx,
    "expected DOM reading order: hero -> portrait -> about -> contact"
  );

  // Contact links must be comfortably tappable (44px / 2.75rem minimum hit target)
  const contactLinkRule = extractRule(mainCss, ".contact-link");
  assert.ok(contactLinkRule, "expected .contact-link rule");
  assert.match(
    contactLinkRule,
    /min-height\s*:\s*(?:44px|2\.75rem|var\(--touch-target-min\))/,
    "expected .contact-link to enforce at least a 44px / 2.75rem touch target height"
  );
  assert.match(
    contactLinkRule,
    /overflow-wrap\s*:\s*(?:anywhere|break-word)/,
    "expected .contact-link to wrap safely on narrow or zoomed viewports"
  );

  // Display font minimum in clamp() should scale down cleanly for narrow/zoomed screens
  const displayToken = tokensCss.match(/--text-display\s*:\s*clamp\(\s*([\d.]+)rem/);
  assert.ok(displayToken, "expected --text-display clamp() token in rem");
  assert.ok(
    Number(displayToken[1]) <= 3.5,
    `expected --text-display minimum <= 3.5rem for 320-375px / zoomed screens, got ${displayToken[1]}rem`
  );
});

test("intermediate tablet and short desktop viewports adapt without clipping, portrait distortion, or locked vertical scroll", async () => {
  const mainCss = await readFile(path.join(rootDir, "styles/main.css"), "utf8");
  const mediaBlocks = extractMediaBlocks(mainCss);

  // Poster must allow vertical scrolling when content exceeds viewport height
  const posterBaseRule = extractRule(mainCss, ".poster");
  assert.ok(posterBaseRule, "expected base .poster rule");
  assert.doesNotMatch(
    posterBaseRule,
    /(?:^|[;\s])height\s*:\s*100d?vh\b/i,
    ".poster must use min-height rather than fixed height: 100dvh/100vh so short/zoomed viewports can scroll"
  );
  assert.doesNotMatch(
    posterBaseRule,
    /overflow(?:-y)?\s*:\s*hidden/i,
    ".poster must not hide vertical overflow"
  );
  assert.match(
    posterBaseRule,
    /overflow-x\s*:\s*clip/,
    ".poster should clip unintended horizontal overflow"
  );

  // Intermediate tablet width media query (above mobile stack, below wide desktop)
  const tabletBlock = mediaBlocks.find(({ query }) => {
    const maxW = query.match(/max-width\s*:\s*(\d+)px/i);
    if (!maxW) return false;
    const px = Number(maxW[1]);
    return px >= 960 && px <= 1200;
  });
  assert.ok(
    tabletBlock,
    "expected an intermediate tablet @media (max-width: ...) block (960px–1200px) to keep 2-column proportions balanced"
  );
  assert.ok(
    extractRule(tabletBlock.body, ".zone-about") ||
      extractRule(tabletBlock.body, ".poster"),
    "expected tablet media query to adapt .poster or .zone-about spacing/geometry"
  );

  // Short desktop viewport media query (max-height)
  const shortViewportBlock = mediaBlocks.find(({ query }) =>
    /max-height\s*:\s*\d+px/i.test(query)
  );
  assert.ok(
    shortViewportBlock,
    "expected a short-viewport @media (max-height: ...) block for short/wide desktop windows"
  );

  const shortPortraitRule = extractRule(shortViewportBlock.body, ".zone-portrait");
  assert.ok(
    shortPortraitRule,
    "expected short-viewport media query to adjust .zone-portrait so 46dvh does not crush its 4:5 aspect ratio"
  );
  assert.match(
    shortPortraitRule,
    /max-height\s*:\s*none/,
    "expected short-viewport .zone-portrait to release dvh max-height cap and scale cleanly via width"
  );
});
