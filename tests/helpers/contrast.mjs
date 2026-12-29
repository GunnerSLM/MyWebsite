import assert from "node:assert/strict";

export function parseRgb(cssColor) {
  const match = cssColor.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  assert.ok(match, `expected computed rgb()/rgba() color, got "${cssColor}"`);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  assert.equal(
    alpha,
    1,
    `expected opaque computed color for contrast calculation, got "${cssColor}"`
  );
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgCss, bgCss) {
  const l1 = relativeLuminance(parseRgb(fgCss));
  const l2 = relativeLuminance(parseRgb(bgCss));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
