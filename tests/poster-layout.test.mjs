import test from "node:test";
import assert from "node:assert/strict";

import { createPosterHarness, VIEWPORT_PRESETS } from "./helpers/poster-harness.mjs";

let harness;

test.before(async () => {
  harness = await createPosterHarness();
});

test.after(async () => {
  await harness?.close();
});

test("Poster renders semantic landmarks, heading hierarchy, live region, static Featured Projects, and clean body markup without JavaScript", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    javaScriptEnabled: false,
  });

  try {
    const structure = await session.page.evaluate(() => {
      const main = document.querySelector("main");
      const footer = document.querySelector("footer");
      const nav = footer?.querySelector("nav");
      const h1s = [...document.querySelectorAll("h1")].map((el) => el.textContent.trim());
      const h2s = [...document.querySelectorAll("h2")].map((el) => el.textContent.trim());
      const h3s = [...document.querySelectorAll("h3")].map((el) => el.textContent.trim());

      const nameplateRole = document.querySelector(".zone-nameplate .nameplate-role")?.textContent.trim() ?? "";
      const portraitImg = document.querySelector(".zone-portrait img");
      const projectLinks = [...document.querySelectorAll(".zone-projects .project-link")].map((link) => {
        const cue = link.querySelector(".project-cue, .project-external-cue");
        return {
          href: link.getAttribute("href"),
          target: link.getAttribute("target"),
          rel: link.getAttribute("rel"),
          title: link.querySelector("h3.project-title")?.textContent.trim() ?? "",
          description: link.querySelector("p.project-description")?.textContent.trim() ?? "",
          hasIcon: Boolean(link.querySelector("img, svg")),
          cueText: cue?.textContent.trim() ?? "",
          cueAriaHidden: cue?.getAttribute("aria-hidden"),
          isInternalCue: Boolean(link.querySelector(".project-cue")),
        };
      });

      const contactGithub = footer?.querySelector('a[href="https://github.com/GunnerSLM"]');
      const contactEmail = footer?.querySelector('a[href^="mailto:"]');
      const liveRegion = footer?.querySelector("[data-copy-status]");

      return {
        bodyClasses: [...document.body.classList],
        hasMain: Boolean(main),
        hasFooter: Boolean(footer),
        footerLabel: footer?.getAttribute("aria-label"),
        hasNav: Boolean(nav),
        navLabel: nav?.getAttribute("aria-label"),
        h1s,
        h2s,
        h3s,
        nameplateRole,
        portrait: portraitImg
          ? {
              srcAttr: portraitImg.getAttribute("src"),
              alt: portraitImg.getAttribute("alt"),
              complete: portraitImg.complete,
              naturalWidth: portraitImg.naturalWidth,
              naturalHeight: portraitImg.naturalHeight,
            }
          : null,
        projectLinks,
        hasContactGithub: Boolean(contactGithub),
        contactGithubText: contactGithub?.textContent.trim() ?? "",
        hasContactEmail: Boolean(contactEmail),
        contactEmailData: contactEmail?.getAttribute("data-contact-email"),
        liveRegion: liveRegion
          ? {
              role: liveRegion.getAttribute("role"),
              ariaLive: liveRegion.getAttribute("aria-live"),
              ariaAtomic: liveRegion.getAttribute("aria-atomic"),
            }
          : null,
      };
    });

    assert.deepEqual(
      structure.bodyClasses,
      [],
      `expected <body> to have no unused non-glossary classes, found: ${structure.bodyClasses.join(", ")}`
    );

    assert.equal(structure.hasMain, true, "expected <main> landmark");
    assert.equal(structure.hasFooter, true, "expected <footer> landmark");
    assert.equal(structure.footerLabel, "Contact", "expected Contact accessible name on <footer>");
    assert.equal(structure.hasNav, true, "expected <nav> landmark inside Contact");
    assert.equal(structure.navLabel, "Contact links", "expected accessible label on Contact <nav>");

    assert.deepEqual(structure.h1s, ["Gunner"], "expected single <h1> displaying Gunner");
    assert.deepEqual(
      structure.h2s,
      ["Featured Projects", "About"],
      "expected <h2> headings for Featured Projects and About"
    );
    assert.deepEqual(
      structure.h3s,
      ["BudgetApp"],
      "expected BudgetApp static <h3> Project title authored directly in HTML (ADR-0001)"
    );
    assert.ok(
      structure.nameplateRole.length > 0 && structure.nameplateRole.split(/\s+/).length <= 5,
      `expected concise role subtitle in Nameplate, got "${structure.nameplateRole}"`
    );

    assert.ok(structure.portrait, "expected Portrait <img>");
    assert.ok(!structure.portrait.srcAttr.startsWith("/"), "Portrait src must be relative");
    assert.ok(structure.portrait.alt && structure.portrait.alt.trim().length > 0, "Portrait must have alt text");
    assert.equal(structure.portrait.complete, true, "Portrait image should finish loading");
    assert.ok(structure.portrait.naturalWidth > 0, "Portrait image should render with non-zero intrinsic width");

    assert.equal(structure.projectLinks.length, 1, "expected only BudgetApp in Featured Projects without JS");
    const [budgetApp] = structure.projectLinks;
    assert.equal(budgetApp.href, "projects/budgetapp/", "BudgetApp href should point to its Project Demo");
    assert.equal(budgetApp.target, null, "BudgetApp Project Demo link should navigate in the same tab");
    assert.equal(budgetApp.rel, null, "BudgetApp internal link should not set external rel");
    assert.equal(budgetApp.title, "BudgetApp");
    assert.equal(
      budgetApp.description,
      "Local-first, self-hosted personal and household budgeting web app backed by SQLite."
    );
    assert.equal(budgetApp.hasIcon, false, "BudgetApp Project item should be typographic-only (no icon)");
    assert.equal(budgetApp.isInternalCue, true, "BudgetApp should use the internal Project cue");
    assert.equal(budgetApp.cueText, "→", "BudgetApp should render the internal → cue");
    assert.equal(budgetApp.cueAriaHidden, "true", "BudgetApp cue must be aria-hidden");

    assert.equal(structure.hasContactGithub, true, "expected direct GitHub link in Contact");
    assert.equal(structure.contactGithubText, "GitHub");
    assert.equal(structure.hasContactEmail, true, "expected direct mailto: email link in Contact");
    assert.ok(structure.contactEmailData?.includes("@"), "expected email data attribute on Contact email link");

    assert.deepEqual(
      structure.liveRegion,
      { role: "status", ariaLive: "polite", ariaAtomic: "true" },
      "expected accessible polite status live region in Contact"
    );
  } finally {
    await session.close();
  }
});

function rectsOverlap(a, b, tolerance = 0.5) {
  return (
    a.left < b.right - tolerance &&
    a.right > b.left + tolerance &&
    a.top < b.bottom - tolerance &&
    a.bottom > b.top + tolerance
  );
}

function parsePolygonVertices(clipPath, boxWidth, boxHeight) {
  const match = clipPath.match(/^polygon\((.+)\)$/i);
  assert.ok(match, `expected polygon() clip-path on About zone, got "${clipPath}"`);

  const resolveCoord = (token, axisSize) => {
    if (token.endsWith("%")) {
      return (Number.parseFloat(token) / 100) * axisSize;
    }
    if (token.endsWith("px") || token === "0") {
      return Number.parseFloat(token);
    }
    assert.fail(`unexpected polygon coordinate unit "${token}" in "${clipPath}"`);
  };

  return match[1].split(",").map((pair) => {
    const [xToken, yToken] = pair.trim().split(/\s+/);
    return {
      x: resolveCoord(xToken, boxWidth),
      y: resolveCoord(yToken, boxHeight),
    };
  });
}

function isPointInsideClockwiseConvexPolygon(point, vertices, tolerance = 0.5) {
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross < -tolerance) {
      return false;
    }
  }
  return true;
}

const ZONE_SELECTORS = Object.freeze({
  Nameplate: ".zone-nameplate",
  Portrait: ".zone-portrait",
  "Featured Projects": ".zone-projects",
  About: ".zone-about",
  Contact: ".zone-contact",
});

for (const [presetName, viewport] of Object.entries(VIEWPORT_PRESETS)) {
  test(`Poster layout geometry holds at ${presetName} (${viewport.width}x${viewport.height})`, async () => {
    const session = await harness.openPoster({
      viewport: presetName,
      reducedMotion: true,
    });

    try {
      const metrics = await session.page.evaluate((zoneSelectors) => {
        const rectOf = (el) => {
          const r = el.getBoundingClientRect();
          return {
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            left: r.left,
            width: r.width,
            height: r.height,
          };
        };

        const zones = {};
        for (const [name, selector] of Object.entries(zoneSelectors)) {
          const el = document.querySelector(selector);
          zones[name] = el ? rectOf(el) : null;
        }

        const projectsListEl = document.querySelector(".projects-list");
        const projectsListRect = projectsListEl ? rectOf(projectsListEl) : null;
        const projectRects = [...document.querySelectorAll(".project-link")].map((el) => ({
          label: el.querySelector(".project-title")?.textContent.trim() ?? "Project",
          rect: rectOf(el),
        }));

        const contactRects = [...document.querySelectorAll(".contact-link")].map((el) => ({
          label: el.textContent.trim(),
          rect: rectOf(el),
        }));

        const posterStyle = getComputedStyle(document.querySelector(".poster"));
        const bodyStyle = getComputedStyle(document.body);
        const aboutEl = document.querySelector(".zone-about");
        const aboutClipPath = aboutEl ? getComputedStyle(aboutEl).clipPath : "none";
        const aboutContentRects = [".about-heading", ".about-bio"].map((selector) => {
          const el = document.querySelector(selector);
          return {
            selector,
            rect: el ? rectOf(el) : null,
          };
        });

        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          posterOverflowY: posterStyle.overflowY,
          bodyOverflowY: bodyStyle.overflowY,
          zones,
          aboutClipPath,
          aboutContentRects,
          projectsListRect,
          projectRects,
          contactRects,
        };
      }, ZONE_SELECTORS);

      // Zero horizontal overflow
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth,
        `expected zero horizontal overflow at ${presetName}, got scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
      );

      // Vertical scrolling is never locked
      for (const [label, overflowY] of [
        [".poster", metrics.posterOverflowY],
        ["body", metrics.bodyOverflowY],
      ]) {
        assert.notEqual(overflowY, "hidden", `${label} must not lock vertical scroll with overflow-y: hidden`);
        assert.notEqual(overflowY, "clip", `${label} must not lock vertical scroll with overflow-y: clip`);
      }

      // All five Poster zones exist, have positive dimensions, and stay within horizontal viewport bounds
      const zoneEntries = Object.entries(metrics.zones);
      for (const [name, rect] of zoneEntries) {
        assert.ok(rect, `expected zone ${name} to render`);
        assert.ok(rect.width > 0 && rect.height > 0, `expected ${name} to have non-zero size`);
        assert.ok(
          rect.left >= -0.5 && rect.right <= metrics.innerWidth + 0.5,
          `expected ${name} (${rect.left}..${rect.right}) to stay within viewport width ${metrics.innerWidth}`
        );
      }

      // Non-overlap between every pair of the five Poster zones
      for (let i = 0; i < zoneEntries.length; i += 1) {
        for (let j = i + 1; j < zoneEntries.length; j += 1) {
          const [nameA, rectA] = zoneEntries[i];
          const [nameB, rectB] = zoneEntries[j];
          assert.equal(
            rectsOverlap(rectA, rectB),
            false,
            `expected ${nameA} and ${nameB} not to overlap at ${presetName}`
          );
        }
      }

      // Above-the-fold fit on standard desktop viewports (1440x900 and 1280x720)
      if (presetName === "desktopWide" || presetName === "desktopCompact") {
        assert.ok(
          metrics.scrollHeight <= metrics.innerHeight + 1,
          `expected entire Poster to fit above the fold at ${presetName}, got scrollHeight=${metrics.scrollHeight} > innerHeight=${metrics.innerHeight}`
        );
        for (const [name, rect] of zoneEntries) {
          assert.ok(
            rect.top >= -0.5 && rect.bottom <= metrics.innerHeight + 1,
            `expected ${name} (${rect.top}..${rect.bottom}) to fit above the fold (${metrics.innerHeight}px) at ${presetName}`
          );
        }
      }

      // True 4:5 Portrait aspect ratio
      const portrait = metrics.zones.Portrait;
      const portraitRatio = portrait.width / portrait.height;
      assert.ok(
        Math.abs(portraitRatio - 0.8) <= 0.02,
        `expected 4:5 (0.80) Portrait aspect ratio at ${presetName}, got ${portraitRatio.toFixed(4)} (${portrait.width.toFixed(1)}x${portrait.height.toFixed(1)})`
      );

      // Minimum 44px touch-target sizing on all interactive controls
      const controls = [...metrics.projectRects, ...metrics.contactRects];
      assert.equal(controls.length, 3, "expected 1 Project link and 2 Contact links");
      for (const { label, rect } of controls) {
        assert.ok(
          rect.height >= 44 && rect.width >= 44,
          `expected interactive control "${label}" to meet 44x44px touch target at ${presetName}, got ${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`
        );
      }

      // Featured Projects single-item layout: left-aligned & capped around 28rem (448px) on desktop/tablet, full-width on mobile
      const [p0] = metrics.projectRects.map((item) => item.rect);
      assert.ok(
        Math.abs(p0.left - metrics.projectsListRect.left) <= 1,
        `expected single Project item to align left to the Poster gutter at ${presetName}`
      );
      if (presetName === "mobile") {
        assert.ok(
          Math.abs(p0.width - metrics.projectsListRect.width) <= 2,
          `expected single Project item to span full column width on mobile, got ${p0.width.toFixed(1)} vs ${metrics.projectsListRect.width.toFixed(1)}`
        );
      } else {
        assert.ok(
          p0.width <= 448 + 1,
          `expected single Project item width to be capped around 28rem (448px) at ${presetName}, got ${p0.width.toFixed(1)}px`
        );
      }

      // About text stays strictly clear of the diagonal clip-path polygon edge
      const aboutRect = metrics.zones.About;
      const aboutPolygon = parsePolygonVertices(
        metrics.aboutClipPath,
        aboutRect.width,
        aboutRect.height
      );
      assert.equal(
        aboutPolygon.length,
        4,
        `expected 4-vertex diagonal polygon on About at ${presetName}, got ${aboutPolygon.length}`
      );
      for (const { selector, rect } of metrics.aboutContentRects) {
        assert.ok(rect, `expected ${selector} to render inside About`);
        const corners = [
          { x: rect.left - aboutRect.left, y: rect.top - aboutRect.top },
          { x: rect.right - aboutRect.left, y: rect.top - aboutRect.top },
          { x: rect.right - aboutRect.left, y: rect.bottom - aboutRect.top },
          { x: rect.left - aboutRect.left, y: rect.bottom - aboutRect.top },
        ];
        for (const corner of corners) {
          assert.equal(
            isPointInsideClockwiseConvexPolygon(corner, aboutPolygon),
            true,
            `expected ${selector} corner (${corner.x.toFixed(1)}, ${corner.y.toFixed(1)}) to stay clear of About diagonal clip-path (${metrics.aboutClipPath}) at ${presetName}`
          );
        }
      }
    } finally {
      await session.close();
    }
  });
}

test("reduced-motion suppresses entrance animations, transitions, and hover/focus lifts while preserving default motion when enabled", async () => {
  // 1. Default motion enabled: entrance animations, transitions, and hover lifts are active
  const defaultSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: false,
  });

  try {
    const defaultMotion = await defaultSession.page.evaluate((selectors) => {
      const zoneAnimations = Object.entries(selectors).map(([name, selector]) => {
        const style = getComputedStyle(document.querySelector(selector));
        return { name, animationName: style.animationName };
      });
      const projectLink = document.querySelector(".project-link");
      const contactLink = document.querySelector(".contact-link");
      return {
        zoneAnimations,
        projectTransitionDuration: getComputedStyle(projectLink).transitionDuration,
        contactTransitionDuration: getComputedStyle(contactLink).transitionDuration,
      };
    }, ZONE_SELECTORS);

    for (const { name, animationName } of defaultMotion.zoneAnimations) {
      assert.notEqual(
        animationName,
        "none",
        `expected ${name} to run an entrance animation when reduced motion is not enabled`
      );
    }
    assert.notEqual(
      defaultMotion.projectTransitionDuration,
      "0s",
      "expected .project-link to define hover/focus transitions under default motion"
    );
    assert.notEqual(
      defaultMotion.contactTransitionDuration,
      "0s",
      "expected .contact-link to define hover transitions under default motion"
    );

    const firstProject = defaultSession.page.locator(".project-link").first();
    await firstProject.hover();
    await defaultSession.page.waitForFunction(() => {
      const el = document.querySelector(".project-link");
      return getComputedStyle(el).transform !== "none";
    });
    const projectHoverTransform = await firstProject.evaluate(
      (el) => getComputedStyle(el).transform
    );
    assert.notEqual(
      projectHoverTransform,
      "none",
      "expected .project-link to lift on hover when reduced motion is not enabled"
    );
  } finally {
    await defaultSession.close();
  }

  // 2. Reduced motion enabled: animations, transitions, and hover/focus lifts are suppressed
  const reducedSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    const reducedState = await reducedSession.page.evaluate((selectors) => {
      const zoneAnimations = Object.entries(selectors).map(([name, selector]) => {
        const style = getComputedStyle(document.querySelector(selector));
        return {
          name,
          animationName: style.animationName,
          animationDuration: style.animationDuration,
        };
      });

      const transitionSelectors = [
        ".project-link",
        ".project-cue",
        ".contact-link",
        ".contact-email-text",
        ".contact-copy-badge",
      ];
      const transitions = transitionSelectors.map((selector) => {
        const style = getComputedStyle(document.querySelector(selector));
        return {
          selector,
          transitionProperty: style.transitionProperty,
          transitionDuration: style.transitionDuration,
        };
      });

      return { zoneAnimations, transitions };
    }, ZONE_SELECTORS);

    for (const { name, animationName } of reducedState.zoneAnimations) {
      assert.equal(
        animationName,
        "none",
        `expected ${name} entrance animation to be suppressed under prefers-reduced-motion: reduce`
      );
    }

    for (const { selector, transitionProperty, transitionDuration } of reducedState.transitions) {
      assert.ok(
        transitionProperty === "none" || transitionDuration === "0s",
        `expected ${selector} transitions to be suppressed under prefers-reduced-motion: reduce, got ${transitionProperty} (${transitionDuration})`
      );
    }

    // Hovering a Project link must not apply a lift transform to the link or its external cue
    const firstProject = reducedSession.page.locator(".project-link").first();
    const restTitleColor = await firstProject
      .locator(".project-title")
      .evaluate((el) => getComputedStyle(el).color);
    await firstProject.hover();
    const hoveredProject = await firstProject.evaluate((el) => ({
      linkTransform: getComputedStyle(el).transform,
      cueTransform: getComputedStyle(el.querySelector(".project-cue")).transform,
      titleColor: getComputedStyle(el.querySelector(".project-title")).color,
    }));
    assert.equal(
      hoveredProject.linkTransform,
      "none",
      "expected .project-link hover lift to be suppressed under reduced motion"
    );
    assert.equal(
      hoveredProject.cueTransform,
      "none",
      "expected .project-cue hover transform to be suppressed under reduced motion"
    );
    assert.notEqual(
      hoveredProject.titleColor,
      restTitleColor,
      "expected .project-link hover color feedback to remain active under reduced motion"
    );

    // Keyboard focus on a Project link must also suppress lift transforms
    await reducedSession.page.mouse.move(0, 0);
    await reducedSession.page.keyboard.press("Tab");
    const focusedProjectTransform = await firstProject.evaluate(
      (el) => getComputedStyle(el).transform
    );
    assert.equal(
      focusedProjectTransform,
      "none",
      "expected .project-link focus-visible lift to be suppressed under reduced motion"
    );

    // Hovering a Contact link must not apply a lift transform while still updating color
    const firstContact = reducedSession.page.locator(".contact-link").first();
    const restContactColor = await firstContact.evaluate((el) => getComputedStyle(el).color);
    await firstContact.hover();
    const hoveredContact = await firstContact.evaluate((el) => ({
      transform: getComputedStyle(el).transform,
      color: getComputedStyle(el).color,
    }));
    assert.equal(
      hoveredContact.transform,
      "none",
      "expected .contact-link hover lift to be suppressed under reduced motion"
    );
    assert.notEqual(
      hoveredContact.color,
      restContactColor,
      "expected .contact-link hover color feedback to remain active under reduced motion"
    );
  } finally {
    await reducedSession.close();
  }
});

function parseRgb(cssColor) {
  const match = cssColor.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  assert.ok(match, `expected computed rgb()/rgba() color, got "${cssColor}"`);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  assert.equal(alpha, 1, `expected opaque computed color for contrast calculation, got "${cssColor}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgCss, bgCss) {
  const l1 = relativeLuminance(parseRgb(fgCss));
  const l2 = relativeLuminance(parseRgb(bgCss));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test("every rendered text/surface color pair across all five Poster zones meets WCAG AA contrast", async () => {
  const session = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });

  try {
    const restColors = await session.page.evaluate(() => {
      const styleOf = (selector) => getComputedStyle(document.querySelector(selector));
      return {
        canvasBg: styleOf(".poster").backgroundColor,
        nameplateName: styleOf("#nameplate-name").color,
        nameplateRole: styleOf(".nameplate-role").color,
        projectBg: styleOf(".project-link").backgroundColor,
        projectTitle: styleOf(".project-title").color,
        projectDesc: styleOf(".project-description").color,
        projectCue: styleOf(".project-cue").color,
        aboutBg: styleOf(".zone-about").backgroundColor,
        aboutHeading: styleOf(".about-heading").color,
        aboutBio: styleOf(".about-bio").color,
        contactBg: styleOf(".zone-contact").backgroundColor,
        contactLink: styleOf(".contact-link").color,
        contactCopiedBadge: styleOf(".contact-copy-badge").color,
      };
    });

    // Hover a Project link to sample accent hover colors
    const firstProject = session.page.locator(".project-link").first();
    await firstProject.hover();
    const projectHoverColors = await firstProject.evaluate((el) => ({
      title: getComputedStyle(el.querySelector(".project-title")).color,
      cue: getComputedStyle(el.querySelector(".project-cue")).color,
    }));

    // Keyboard-focus a Project link to sample focus-visible outline color
    await session.page.mouse.move(0, 0);
    await session.page.keyboard.press("Tab");
    const projectFocusOutline = await firstProject.evaluate(
      (el) => getComputedStyle(el).outlineColor
    );

    // Hover a Contact link to sample Contact hover color
    const firstContact = session.page.locator(".contact-link").first();
    await firstContact.hover();
    const contactHoverColor = await firstContact.evaluate(
      (el) => getComputedStyle(el).color
    );

    const pairs = [
      ["Nameplate name on canvas", restColors.nameplateName, restColors.canvasBg],
      ["Nameplate muted role on canvas", restColors.nameplateRole, restColors.canvasBg],
      ["Project title on Project surface", restColors.projectTitle, restColors.projectBg],
      ["Project muted description on Project surface", restColors.projectDesc, restColors.projectBg],
      ["Project muted external cue on Project surface", restColors.projectCue, restColors.projectBg],
      ["Project hover accent title on Project surface", projectHoverColors.title, restColors.projectBg],
      ["Project hover accent cue on Project surface", projectHoverColors.cue, restColors.projectBg],
      ["Project focus-visible accent outline on canvas", projectFocusOutline, restColors.canvasBg],
      ["About heading on About surface", restColors.aboutHeading, restColors.aboutBg],
      ["About muted copy on About surface", restColors.aboutBio, restColors.aboutBg],
      ["Contact link on Contact surface", restColors.contactLink, restColors.contactBg],
      ["Contact hover link on Contact surface", contactHoverColor, restColors.contactBg],
      ["Contact Copied badge on Contact surface", restColors.contactCopiedBadge, restColors.contactBg],
    ];

    for (const [label, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      assert.ok(
        ratio >= 4.5,
        `expected ${label} (${fg} on ${bg}) to meet WCAG AA >= 4.5:1, got ${ratio.toFixed(2)}:1`
      );
    }
  } finally {
    await session.close();
  }
});

test("Poster stays locked to its light editorial palette under OS dark color-scheme preference", async () => {
  const lightSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    colorScheme: "light",
  });
  const darkSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
    colorScheme: "dark",
  });

  try {
    const readPalette = (page) =>
      page.evaluate(() => ({
        colorScheme: getComputedStyle(document.documentElement).colorScheme,
        canvasBg: getComputedStyle(document.querySelector(".poster")).backgroundColor,
        ink: getComputedStyle(document.querySelector("#nameplate-name")).color,
        aboutBg: getComputedStyle(document.querySelector(".zone-about")).backgroundColor,
        contactBg: getComputedStyle(document.querySelector(".zone-contact")).backgroundColor,
      }));

    const [lightPalette, darkPalette] = await Promise.all([
      readPalette(lightSession.page),
      readPalette(darkSession.page),
    ]);

    assert.equal(darkPalette.colorScheme, "light", "expected document color-scheme locked to light");
    assert.deepEqual(
      darkPalette,
      lightPalette,
      "expected rendered Poster palette to remain identical under dark OS preference"
    );
  } finally {
    await Promise.all([lightSession.close(), darkSession.close()]);
  }
});

test("Featured Projects adapts cleanly for 1, 2, and 3 Project items on desktop and stacks on mobile", async () => {
  const desktopSession = await harness.openPoster({
    viewport: "desktopWide",
    reducedMotion: true,
  });
  const mobileSession = await harness.openPoster({
    viewport: "mobile",
    reducedMotion: true,
  });

  try {
    const measureItems = (page, count) =>
      page.evaluate((targetCount) => {
        const list = document.querySelector(".projects-list");
        const template = list.querySelector(".project-item");
        while (list.children.length > 1) {
          list.lastElementChild.remove();
        }
        while (list.children.length < targetCount) {
          list.appendChild(template.cloneNode(true));
        }
        const listRect = list.getBoundingClientRect();
        const itemRects = [...list.querySelectorAll(".project-link")].map((el) => {
          const r = el.getBoundingClientRect();
          return {
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            left: r.left,
            width: r.width,
            height: r.height,
          };
        });
        return {
          listWidth: listRect.width,
          listLeft: listRect.left,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          itemRects,
        };
      }, count);

    // Desktop: 1 item left-aligned & capped around 28rem (448px)
    const d1 = await measureItems(desktopSession.page, 1);
    assert.equal(d1.itemRects.length, 1);
    assert.ok(Math.abs(d1.itemRects[0].left - d1.listLeft) <= 1, "1 item left-aligned on desktop");
    assert.ok(d1.itemRects[0].width <= 448 + 1, "1 item capped around 28rem on desktop");
    assert.ok(d1.itemRects[0].width < d1.listWidth - 20, "1 item should not stretch across full wide container");

    // Desktop: 2 items side-by-side
    const d2 = await measureItems(desktopSession.page, 2);
    assert.equal(d2.itemRects.length, 2);
    assert.ok(Math.abs(d2.itemRects[0].top - d2.itemRects[1].top) <= 2, "2 items sit in a horizontal row on desktop");
    assert.ok(d2.itemRects[0].right <= d2.itemRects[1].left + 1, "2 items sit side-by-side left-to-right");
    assert.ok(
      d2.itemRects[1].right >= d2.listLeft + d2.listWidth - 4,
      "2 items span the Featured Projects container cleanly"
    );

    // Desktop: 3 items in a 3-column row
    const d3 = await measureItems(desktopSession.page, 3);
    assert.equal(d3.itemRects.length, 3);
    assert.ok(
      Math.abs(d3.itemRects[0].top - d3.itemRects[1].top) <= 2 &&
        Math.abs(d3.itemRects[1].top - d3.itemRects[2].top) <= 2,
      "3 items sit in a 3-column horizontal row on desktop"
    );
    assert.ok(
      d3.itemRects[0].right <= d3.itemRects[1].left + 1 &&
        d3.itemRects[1].right <= d3.itemRects[2].left + 1,
      "3 items sit side-by-side left-to-right"
    );

    // Mobile: 2 and 3 items stack in a single column with zero horizontal overflow
    for (const count of [2, 3]) {
      const m = await measureItems(mobileSession.page, count);
      assert.ok(m.scrollWidth <= m.innerWidth, `zero horizontal overflow on mobile with ${count} items`);
      for (let i = 0; i < count - 1; i += 1) {
        assert.ok(
          m.itemRects[i].bottom <= m.itemRects[i + 1].top + 1,
          `expected items to stack vertically on mobile (${count} items)`
        );
        assert.ok(
          Math.abs(m.itemRects[i].left - m.itemRects[i + 1].left) <= 2,
          `expected items to align in a single column on mobile (${count} items)`
        );
      }
    }
  } finally {
    await Promise.all([desktopSession.close(), mobileSession.close()]);
  }
});
