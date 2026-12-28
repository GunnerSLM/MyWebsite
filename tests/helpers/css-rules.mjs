/**
 * Extracts all top-level @media blocks as { query, body } pairs,
 * handling nested braces cleanly.
 */
export function extractMediaBlocks(css) {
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
export function extractRule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`);
  const match = css.match(re);
  return match ? match[1] : null;
}
