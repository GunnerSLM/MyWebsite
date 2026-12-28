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

  const projectsRule = extractRule(mobileBlock.body, ".zone-projects");
  assert.ok(projectsRule, "expected .zone-projects rule inside mobile media query");
  assert.match(
    projectsRule,
    /width\s*:\s*100%/,
    "expected .zone-projects to span full width on mobile"
  );

  const projectsListRule = extractRule(mobileBlock.body, ".projects-list");
  assert.ok(projectsListRule, "expected .projects-list rule inside mobile media query");
  assert.match(
    projectsListRule,
    /grid-template-columns\s*:\s*(?:minmax\(0,\s*1fr\)|1fr)|flex-direction\s*:\s*column/,
    "expected .projects-list to stack Featured Projects into a single column (one Project per row) on mobile"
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

  // DOM reading order matches five-zone stack: nameplate -> portrait -> featured projects -> about -> contact
  const nameplateIdx = html.indexOf("zone-nameplate");
  const portraitIdx = html.indexOf("zone-portrait");
  const projectsIdx = html.indexOf("zone-projects");
  const aboutIdx = html.indexOf("zone-about");
  const contactIdx = html.indexOf("zone-contact");
  assert.ok(
    nameplateIdx > -1 &&
      nameplateIdx < portraitIdx &&
      portraitIdx < projectsIdx &&
      projectsIdx < aboutIdx &&
      aboutIdx < contactIdx,
    "expected DOM reading order: nameplate -> portrait -> featured projects -> about -> contact"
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

  // Project links must also meet touch-target height and prevent horizontal overflow
  const projectLinkRule = extractRule(mainCss, ".project-link");
  assert.ok(projectLinkRule, "expected .project-link rule");
  assert.match(
    projectLinkRule,
    /min-height\s*:\s*(?:44px|2\.75rem|var\(--touch-target-min\))/,
    "expected .project-link to enforce at least a 44px / 2.75rem touch target height"
  );
  assert.match(
    projectLinkRule,
    /max-width\s*:\s*100%/,
    "expected .project-link to constrain max-width to 100% to prevent horizontal overflow"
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

  const tabletProjectsRule = extractRule(tabletBlock.body, ".zone-projects");
  assert.ok(
    tabletProjectsRule,
    "expected tablet media query to tighten .zone-projects spacing above the diagonal About wedge"
  );
  assert.match(
    tabletProjectsRule,
    /padding(?:-[a-z]+)?\s*:/,
    "expected tablet .zone-projects rule to tighten padding for narrow desktop / tablet widths"
  );

  const tabletProjectsListRule = extractRule(tabletBlock.body, ".projects-list");
  assert.ok(
    tabletProjectsListRule,
    "expected tablet media query to tighten .projects-list gap while preserving three columns"
  );
  assert.match(
    tabletProjectsListRule,
    /gap\s*:/,
    "expected tablet .projects-list rule to tighten column gap"
  );
  assert.doesNotMatch(
    tabletProjectsListRule,
    /grid-template-columns\s*:\s*(?:minmax\(0,\s*1fr\)|1fr)|flex-direction\s*:\s*column/,
    "tablet .projects-list must remain a three-column horizontal row rather than collapsing to one column"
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

  const shortProjectsRule = extractRule(shortViewportBlock.body, ".zone-projects");
  assert.ok(
    shortProjectsRule,
    "expected short-viewport media query to tighten .zone-projects spacing so all five zones scroll cleanly without overlap"
  );
  assert.match(
    shortProjectsRule,
    /padding(?:-block)?\s*:/,
    "expected short-viewport .zone-projects to tighten vertical padding"
  );
});

test("desktop portrait frame shrinks width proportionally when max-height caps it, preserving 4:5 aspect ratio", async () => {
  const [mainCss, tokensCss] = await Promise.all([
    readFile(path.join(rootDir, "styles/main.css"), "utf8"),
    readFile(path.join(rootDir, "styles/tokens.css"), "utf8"),
  ]);

  const portraitRule = extractRule(mainCss, ".zone-portrait");
  assert.ok(portraitRule, "expected base .zone-portrait rule");
  assert.match(
    portraitRule,
    /aspect-ratio\s*:\s*4\s*\/\s*5/,
    "expected .zone-portrait to declare aspect-ratio: 4 / 5"
  );
  assert.match(
    portraitRule,
    /width\s*:\s*min\(\s*var\(--portrait-width\)\s*,\s*calc\(\s*var\(--portrait-max-height\)\s*\*\s*(?:0\.8|4\s*\/\s*5)\s*\)\s*\)/,
    "expected .zone-portrait width to shrink proportionally with --portrait-max-height so 4:5 is never distorted on 1280x720, 1280x800, or 1440x900 viewports"
  );

  // Verify numeric 4:5 invariance for common desktop viewports against token values
  const widthToken = tokensCss.match(/--portrait-width\s*:\s*clamp\(\s*(\d+)px\s*,\s*([\d.]+)vw\s*,\s*(\d+)px\s*\)/);
  const maxHeightToken = tokensCss.match(/--portrait-max-height\s*:\s*([\d.]+)d?vh/);
  assert.ok(widthToken, "expected --portrait-width clamp(px, vw, px) token");
  assert.ok(maxHeightToken, "expected --portrait-max-height dvh token");

  const [, minW, vwPct, maxW] = widthToken.map(Number);
  const maxHeightPct = Number(maxHeightToken[1]);

  for (const [vw, vh] of [
    [1280, 720],
    [1280, 800],
    [1440, 900],
  ]) {
    const preferredWidth = Math.min(maxW, Math.max(minW, (vw * vwPct) / 100));
    const maxHeightPx = (vh * maxHeightPct) / 100;
    const computedWidth = Math.min(preferredWidth, maxHeightPx * 0.8);
    const computedHeight = Math.min(computedWidth * 1.25, maxHeightPx);
    const ratio = computedWidth / computedHeight;
    assert.ok(
      Math.abs(ratio - 0.8) < 1e-6,
      `expected 4:5 (0.8) aspect ratio at ${vw}x${vh}, got ${ratio.toFixed(4)}`
    );
  }

  // Tablet breakpoint should override --portrait-width rather than bypassing the proportional width formula
  const mediaBlocks = extractMediaBlocks(mainCss);
  const tabletBlock = mediaBlocks.find(({ query }) => {
    const maxWMatch = query.match(/max-width\s*:\s*(\d+)px/i);
    return maxWMatch && Number(maxWMatch[1]) >= 960 && Number(maxWMatch[1]) <= 1200;
  });
  assert.ok(tabletBlock, "expected intermediate tablet media query");
  const tabletPortraitRule = extractRule(tabletBlock.body, ".zone-portrait");
  if (tabletPortraitRule) {
    assert.doesNotMatch(
      tabletPortraitRule,
      /(?:^|[;\s])width\s*:/,
      "tablet .zone-portrait should override --portrait-width rather than width so height-capped 4:5 ratio stays intact"
    );
  }
});
