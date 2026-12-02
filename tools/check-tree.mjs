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
// 3. An app's tsconfig/jsconfig stays in its folder. A config's `extends`,
//    `baseUrl` and `paths` steer the build; one that points outside the app
//    (or at a config package, which resolves outside) would let unsigned bytes
//    change how signed code is built. Bonsai refuses an out-of-folder `extends`
//    too. This check is deliberately STRICTER than TypeScript, not a model of
//    it: every path-valued setting in the whole chain must be a plain relative
//    path inside the app, no `${...}` templates, `*` only as a whole trailing
//    segment, `paths` checked against every `baseUrl` in the chain, and a bare
//    import may not walk with `.`/`..`.
// 4. No symlinks anywhere in an app: one could point any of the above outside.
//
// This is an early warning so we never publish what Bonsai would refuse. The
// guarantee is Bonsai's own: for a first-party app it refuses any build whose
// real inputs (esbuild's metafile) fall outside the app's folder.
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

// An app's folder holds only real files and folders: a symlink could point a
// config, an import or a build input anywhere.
const SYMLINK = "is a symlink; an app's folder may hold only real files and folders";
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) problems.push(`${relative(root, path)}: ${SYMLINK}`);
    else if (entry.isDirectory()) yield* walk(path);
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
  // Bare: the host provides it, unless it walks with `.`/`..` segments, which a
  // tsconfig `paths` wildcard would carry straight out of the folder.
  if (!specifier.startsWith(".")) return specifier.split("/").some((part) => part === "." || part === "..");
  const outside = (target) => {
    const rel = relative(appDir, target);
    return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  };
  const asPath = resolve(dirname(file), specifier);
  const asUrl = fileURLToPath(new URL(specifier, pathToFileURL(file)));
  return outside(asPath) || outside(asUrl);
}

// tsconfig files are JSON with comments and trailing commas.
function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i === -1) throw new Error("unterminated comment");
      i++;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const CONFIG = /^(tsconfig|jsconfig)(\..+)?\.json$/;

const inApp = (appDir, path) => {
  const rel = relative(appDir, path);
  return !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
};

// TypeScript merges compiler options down an `extends` chain: a `paths` defined
// in one config resolves against a `baseUrl` that another config in the chain
// may set. So check each leaf config's whole chain, and test every `paths`
// target against its own config's folder AND every `baseUrl` in the chain.
function checkChain(appDir, app, leaf) {
  const chain = [];
  const visit = (configFile) => {
    if (chain.some((link) => link.file === configFile)) return;
    const where = relative(root, configFile);
    const refuse = (what) =>
      problems.push(`${where}: ${what}, outside ${PLUGINS}/${app}/; an app's build settings must stay in its folder`);
    let config;
    try {
      config = parseJsonc(readFileSync(configFile, "utf8"));
    } catch (error) {
      problems.push(`${where}: could not be read as a tsconfig (${error.message}); refusing rather than guessing`);
      return;
    }
    const dir = dirname(configFile);
    // `${configDir}` and friends are substituted by TypeScript; refuse rather than model them.
    if (readFileSync(configFile, "utf8").includes("${"))
      problems.push(`${where}: uses a \${...} template; an app's build settings must be plain paths`);
    chain.push({ file: configFile, dir, config, options: config?.compilerOptions ?? {}, refuse });
    for (const base of config?.extends === undefined ? [] : [config.extends].flat()) {
      if (typeof base !== "string") {
        refuse(`'extends' is not a string`);
        continue;
      }
      if (!base.startsWith(".") || leavesApp(appDir, configFile, base)) {
        refuse(`'extends' names '${base}'`);
        continue;
      }
      const target = resolve(dir, base);
      const file = exists(target) ? target : `${target}.json`;
      if (!exists(file)) continue;
      if (lstatSync(file).isSymbolicLink()) problems.push(`${relative(root, file)}: ${SYMLINK}`);
      else visit(file);
    }
  };
  visit(leaf);
  const bases = [];
  for (const link of chain) {
    const baseUrl = link.options.baseUrl;
    if (baseUrl === undefined) continue;
    const base = resolve(link.dir, String(baseUrl));
    if (!inApp(appDir, base) || /%|\\/.test(String(baseUrl))) link.refuse(`'baseUrl' is '${baseUrl}'`);
    else bases.push(base);
  }
  // A plain relative path: no encodings, no backslashes, not absolute, and `*`
  // only as a whole last segment (`./src/*`), so a wildcard can never splice
  // into `..` or a dotted name.
  const plain = (value) =>
    typeof value === "string" &&
    !/%|\\|\$\{/.test(value) &&
    !isAbsolute(value) &&
    (!value.includes("*") || /^(?:[^*]*\/)?\*$/.test(value));
  // Globs are fine where TypeScript takes globs (`include: ["src/**/*.ts"]`).
  const plainGlob = (value) => typeof value === "string" && !/%|\\|\$\{/.test(value) && !isAbsolute(value);
  for (const link of chain) {
    for (const [alias, targets] of Object.entries(link.options.paths ?? {}))
      for (const target of [targets].flat())
        if (!plain(target) || [link.dir, ...bases].some((base) => !inApp(appDir, resolve(base, target.replace(/\*$/, "x")))))
          link.refuse(`'paths' maps '${alias}' to '${target}'`);
    // Path-valued settings esbuild ignores today, held to the same rule so a
    // future build step cannot be steered outside the app through them.
    const others = [
      ["files", link.config?.files],
      ["include", link.config?.include],
      ["references", (link.config?.references ?? []).map((ref) => ref?.path)],
      ["rootDirs", link.options.rootDirs],
      ["typeRoots", link.options.typeRoots],
      ["rootDir", link.options.rootDir],
    ];
    for (const [name, values] of others)
      for (const value of values === undefined ? [] : [values].flat())
        if (!plainGlob(value) || !inApp(appDir, resolve(link.dir, value.replaceAll("*", "x"))))
          link.refuse(`'${name}' names '${value}'`);
  }
}

const pluginsDir = join(root, PLUGINS);
if (exists(pluginsDir))
  for (const app of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (app.isSymbolicLink()) problems.push(`${PLUGINS}/${app.name}: ${SYMLINK}`);
    if (!app.isDirectory()) continue;
    const appDir = join(pluginsDir, app.name);
    for (const file of walk(appDir)) {
      if (CONFIG.test(file.slice(dirname(file).length + 1))) checkChain(appDir, app.name, file);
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
  for (const problem of new Set(problems)) console.error(problem);
  process.exit(1);
}
console.log("check-tree: ok");
