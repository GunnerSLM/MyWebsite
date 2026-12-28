import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

async function main() {
  const [tokensCss, mainCss, indexHtml] = await Promise.all([
    readFile(path.join(rootDir, "styles/tokens.css"), "utf8"),
    readFile(path.join(rootDir, "styles/main.css"), "utf8"),
    readFile(path.join(rootDir, "index.html"), "utf8"),
  ]);

  const errors = [];

  // 1. No hardcoded hex colors in styles/main.css
  const cleanMainCss = stripCssComments(mainCss);
  const hexMatches = [...cleanMainCss.matchAll(/#[0-9a-fA-F]{3,8}\b/g)];
  if (hexMatches.length > 0) {
    const uniqueHexes = [...new Set(hexMatches.map((m) => m[0]))];
    errors.push(
      `Hardcoded hex color(s) in styles/main.css (move to styles/tokens.css): ${uniqueHexes.join(", ")}`
    );
  }

  // 2. Every custom property declared in styles/tokens.css must be referenced
  const cleanTokensCss = stripCssComments(tokensCss);
  const declaredTokens = new Set(
    [...cleanTokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1])
  );
  const combinedSource = `${cleanTokensCss}\n${cleanMainCss}\n${indexHtml}`;
  const usedTokens = new Set(
    [...combinedSource.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1])
  );

  const unusedTokens = [...declaredTokens].filter((token) => !usedTokens.has(token));
  if (unusedTokens.length > 0) {
    errors.push(
      `Unused custom property token(s) in styles/tokens.css: ${unusedTokens.join(", ")}`
    );
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`CSS lint error: ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `CSS lint passed (${declaredTokens.size} tokens checked, 0 unused, 0 hardcoded hex colors in styles/main.css)`
  );
}

main();
