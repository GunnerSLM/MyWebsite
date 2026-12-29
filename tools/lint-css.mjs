import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

const CSS_BUNDLES = [
  {
    name: "Poster",
    tokensPath: "styles/tokens.css",
    stylesPath: "styles/main.css",
    htmlPath: "index.html",
  },
  {
    name: "BudgetApp Project Demo",
    tokensPath: "projects/budgetapp/tokens.css",
    stylesPath: "projects/budgetapp/styles.css",
    htmlPath: "projects/budgetapp/index.html",
  },
];

async function lintBundle(bundle) {
  const [tokensCss, stylesCss, html] = await Promise.all([
    readFile(path.join(rootDir, bundle.tokensPath), "utf8"),
    readFile(path.join(rootDir, bundle.stylesPath), "utf8"),
    readFile(path.join(rootDir, bundle.htmlPath), "utf8"),
  ]);

  const errors = [];

  // 1. No hardcoded hex colors in component stylesheet
  const cleanStylesCss = stripCssComments(stylesCss);
  const hexMatches = [...cleanStylesCss.matchAll(/#[0-9a-fA-F]{3,8}\b/g)];
  if (hexMatches.length > 0) {
    const uniqueHexes = [...new Set(hexMatches.map((m) => m[0]))];
    errors.push(
      `Hardcoded hex color(s) in ${bundle.stylesPath} (move to ${bundle.tokensPath}): ${uniqueHexes.join(", ")}`
    );
  }

  // 2. Every custom property declared in tokens file must be referenced
  const cleanTokensCss = stripCssComments(tokensCss);
  const declaredTokens = new Set(
    [...cleanTokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1])
  );
  const combinedSource = `${cleanTokensCss}\n${cleanStylesCss}\n${html}`;
  const usedTokens = new Set(
    [...combinedSource.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1])
  );

  const unusedTokens = [...declaredTokens].filter((token) => !usedTokens.has(token));
  if (unusedTokens.length > 0) {
    errors.push(
      `Unused custom property token(s) in ${bundle.tokensPath}: ${unusedTokens.join(", ")}`
    );
  }

  return { tokenCount: declaredTokens.size, errors };
}

async function main() {
  const results = await Promise.all(CSS_BUNDLES.map((bundle) => lintBundle(bundle)));
  const errors = results.flatMap((result) => result.errors);
  const totalTokens = results.reduce((sum, result) => sum + result.tokenCount, 0);

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`CSS lint error: ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `CSS lint passed (${totalTokens} tokens checked across ${CSS_BUNDLES.length} bundles, 0 unused, 0 hardcoded hex colors)`
  );
}

main();
