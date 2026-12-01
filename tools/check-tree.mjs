#!/usr/bin/env node
// Refuse a tree that Bonsai would refuse, or that could load code no digest covers.
//
// 1. No build inputs above the apps. An app's build reads the nearest
//    tsconfig.json, jsconfig.json or package.json above its folder, and a bare
//    import resolves through any node_modules above it. Bonsai's signature gate
//    refuses the whole marketplace when one sits at the repo root or in
//    plugins/, so a publish that adds one would cut every user off.
// 2. An app imports only from its own folder. Each app's digest covers its own
//    folder, so a relative or absolute import that leaves it would load bytes
//    the app's digest does not pin. Bonsai does not check this; we do, here.
//    Only literal specifiers can be checked: a computed import is up to review.
//
// Usage: node tools/check-tree.mjs [root]   (exit 1 on any problem)

import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? ".");
const PLUGINS = "plugins";
const BUILD_INPUTS = ["tsconfig.json", "jsconfig.json", "package.json", "node_modules"];
const CODE = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx"]);
// import x from "s" / export {x} from "s" / import "s" / import("s") / require("s")
const SPECIFIERS = [
  /\bfrom\s*["']([^"'\n]+)["']/g,
  /\bimport\s*["']([^"'\n]+)["']/g,
  /\bimport\s*\(\s*["'`]([^"'`\n]+)["'`]\s*\)/g,
  /\brequire\s*\(\s*["'`]([^"'`\n]+)["'`]\s*\)/g,
];

const problems = [];
const exists = (path) => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
};

for (const dir of [root, join(root, PLUGINS)])
  for (const name of BUILD_INPUTS) {
    const path = join(dir, name);
    if (exists(path))
      problems.push(
        `${relative(root, path)}: would reach every app's build and no digest covers it; Bonsai refuses the whole marketplace`,
      );
  }

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

// Node resolves an ESM specifier as a URL (so `%2e%2e` and `\` act as `..` and
// `/`) while a bundler may resolve it as a path. Refuse when EITHER reading
// leaves the app, and refuse any encoding or scheme that makes them disagree.
function leavesApp(appDir, file, specifier) {
  if (/%2e|%2f|%5c|\\/i.test(specifier)) return true;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(specifier);
  if (scheme) return scheme[1].toLowerCase() !== "node";
  if (isAbsolute(specifier)) return true;
  if (!specifier.startsWith(".")) return false; // bare: the host provides it
  const outside = (target) => {
    const rel = relative(appDir, target);
    return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  };
  const asPath = resolve(dirname(file), specifier);
  const asUrl = fileURLToPath(new URL(specifier, pathToFileURL(file)));
  return outside(asPath) || outside(asUrl);
}

const pluginsDir = join(root, PLUGINS);
if (exists(pluginsDir))
  for (const app of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    const appDir = join(pluginsDir, app.name);
    for (const file of walk(appDir)) {
      if (!CODE.has(extname(file))) continue;
      const text = readFileSync(file, "utf8");
      for (const pattern of SPECIFIERS)
        for (const match of text.matchAll(pattern))
          if (leavesApp(appDir, file, match[1]))
            problems.push(
              `${relative(root, file)}: imports '${match[1]}', outside ${PLUGINS}/${app.name}/; an app may import only from its own folder`,
            );
    }
  }

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log("check-tree: ok");
