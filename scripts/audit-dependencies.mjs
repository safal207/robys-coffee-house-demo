import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { HOME_STYLESHEET_FILE, HOME_STYLE_INPUTS } from "./home-styles-bundle.mjs";

const ROOT = process.cwd();
const REPORT_DIR = join(ROOT, ".artifacts");
const REPORT_PATH = join(REPORT_DIR, "dependency-graph.json");
const CHECK_MODE = process.argv.includes("--check");
const IGNORED_DIRECTORIES = new Set([".git", "node_modules", ".artifacts", "dist", "coverage"]);
const TRAVERSABLE_EXTENSIONS = new Set([".html", ".htm", ".css", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".json", ".webmanifest"]);
const RUNTIME_EXTENSIONS = new Set([".css", ".js", ".mjs", ".cjs"]);
const RESOLUTION_EXTENSIONS = ["", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".css", ".json", ".webmanifest", ".html"];

function toRepoPath(path) {
  return relative(ROOT, path).split(sep).join("/");
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) return [];
    const absolute = join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [toRepoPath(absolute)];
  });
}

const allFiles = walk(ROOT).sort();
const fileSet = new Set(allFiles);
const topLevelDirectories = new Set(
  readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name))
    .map((entry) => entry.name)
);

function isExternal(reference) {
  return /^(?:[a-z]+:)?\/\//i.test(reference) || /^(?:data|mailto|tel|javascript):/i.test(reference) || reference.startsWith("#");
}

function stripDecorators(reference) {
  return reference.trim().replace(/^['"]|['"]$/g, "").split("#", 1)[0].split("?", 1)[0].trim();
}

function candidatePaths(source, reference) {
  const cleaned = stripDecorators(reference);
  if (!cleaned || isExternal(cleaned) || cleaned.includes("${")) return [];

  const sourceDirectory = dirname(source);
  const bases = [];
  if (cleaned.startsWith("/")) {
    bases.push(cleaned.slice(1));
  } else {
    const firstSegment = cleaned.split("/", 1)[0];
    if (topLevelDirectories.has(firstSegment) || fileSet.has(cleaned)) bases.push(cleaned);
    bases.push(normalize(join(sourceDirectory, cleaned)).split(sep).join("/"));
  }

  const resolved = [];
  for (const base of [...new Set(bases)]) {
    for (const extension of RESOLUTION_EXTENSIONS) {
      const candidate = `${base}${extension}`.replace(/^\.\//, "");
      if (fileSet.has(candidate)) resolved.push(candidate);
    }
    for (const indexName of ["index.js", "index.ts", "index.mjs", "index.css", "index.html"]) {
      const candidate = join(base, indexName).split(sep).join("/");
      if (fileSet.has(candidate)) resolved.push(candidate);
    }
  }
  return [...new Set(resolved)];
}

function looksLikeLocalPath(value) {
  const cleaned = stripDecorators(value);
  if (!cleaned || isExternal(cleaned)) return false;
  return /(?:^|\/)[^/]+\.(?:css|js|mjs|cjs|ts|tsx|json|webmanifest|html?|svg|png|jpe?g|webp|gif|avif|mp4|webm|woff2?|ttf|ico)$/i.test(cleaned);
}

function literalReferences(content) {
  const references = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^'";]+?\s+from\s+)?["']([^"']+)["']/g,
    /\b(?:import|require|fetch)\s*\(\s*["']([^"']+)["']/g,
    /\b(?:register|Worker|SharedWorker)\s*\(\s*["']([^"']+)["']/g,
    /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi,
    /@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?/gi,
    /url\(\s*["']?([^"')]+)["']?\s*\)/gi,
    /["']([^"'\n]+)["']/g
  ];

  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      if (looksLikeLocalPath(match[1])) references.push(match[1]);
    }
  }
  return [...new Set(references)];
}

function templateReferences(content) {
  const templates = [];
  for (const match of content.matchAll(/`([^`]*\$\{[^`]+)`/g)) {
    const raw = match[1];
    const withoutQuery = raw.split("?", 1)[0];
    if (/\.(?:css|js|mjs|cjs)(?:$|[^a-z0-9])/i.test(withoutQuery)) templates.push(raw);
  }
  return [...new Set(templates)];
}

function templateMatches(source, template) {
  const cleaned = stripDecorators(template);
  const staticPattern = cleaned
    .split(/\$\{[^}]+\}/g)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]+");

  const candidates = [];
  const sourceDirectory = dirname(source);
  const firstSegment = cleaned.split("/", 1)[0];
  const prefixes = topLevelDirectories.has(firstSegment)
    ? [""]
    : [sourceDirectory === "." ? "" : `${sourceDirectory}/`, ""];

  for (const prefix of prefixes) {
    const regex = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${staticPattern}$`);
    candidates.push(...allFiles.filter((path) => regex.test(path)));
  }
  return [...new Set(candidates)];
}

const htmlRoots = allFiles.filter((path) => /\.html?$/i.test(path));
const buildRoots = ["src/app.ts"].filter((path) => fileSet.has(path));
// Only the Expo entry copied into a real Android prebuild is a native root.
// An unused sibling module or a detached entry must still fail the audit.
const apkWorkflow = ".github/workflows/mobile-android-apk.yml";
if (fileSet.has("mobile-app/App.js") && fileSet.has(apkWorkflow)) {
  const commands = readFileSync(join(ROOT, apkWorkflow), "utf8").split(/\r?\n/).map(line => line.trim());
  if (commands.includes("cp mobile-app/App.js android-build/App.js") &&
      commands.includes("npx expo prebuild --platform android --no-install")) buildRoots.push("mobile-app/App.js");
}
// Backend entry points are reachable through their actual npm start commands,
// not through browser HTML. Detached server files remain detectable as orphans.
const packageScripts = fileSet.has("package.json") ? JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts ?? {} : {};
const serviceRoots = ["counter/server.mjs", "counter/provision.mjs", "counter/hosted.mjs"].filter((path) =>
  fileSet.has(path) && Object.values(packageScripts).includes(`node ${path}`));
const roots = [...new Set([...htmlRoots, ...buildRoots, ...serviceRoots])];
const reachable = new Set();
const edges = [];
const unresolved = [];
const suspicious = [];
const suspiciousMatches = new Set();
const queue = [...roots];

while (queue.length) {
  const source = queue.shift();
  if (!source || reachable.has(source) || !fileSet.has(source)) continue;
  reachable.add(source);

  const extension = extname(source).toLowerCase();
  if (!TRAVERSABLE_EXTENSIONS.has(extension)) continue;

  let content;
  try {
    content = readFileSync(join(ROOT, source), "utf8");
  } catch {
    continue;
  }

  for (const reference of literalReferences(content)) {
    const targets = candidatePaths(source, reference);
    if (!targets.length) {
      unresolved.push({ source, reference });
      continue;
    }
    for (const target of targets) {
      edges.push({ source, target, kind: "literal", reference });
      if (!reachable.has(target)) queue.push(target);
    }
  }

  for (const template of templateReferences(content)) {
    const matches = templateMatches(source, template);
    matches.forEach((path) => suspiciousMatches.add(path));
    suspicious.push({ source, template, matches });
  }
}

// These readable inputs emit root-level modules or cache-isolated CSS. Follow a build edge
// only AFTER the emitted module is reached from an entry point. Do not whitelist
// src/** or make every build output a root: detached source/output pairs must fail.
// Runtime imports are resolved from the emitted module, not from the source dir.
// Exact source/output byte parity remains enforced by the generated-runtime gate.
for (const [runtime, input, importer, importBase = runtime] of [
  ...HOME_STYLE_INPUTS.map(input => [HOME_STYLESHEET_FILE, input]),
  ...["styles-v2.css", "menu-premium.css", "menu-family.css", "menu-product-reveal.css", "pairing-posters.css", "menu-stability.css", "menu-combos.css", "combo-entry.css", "choice-help.css", "menu-security-v2.css", "brand-photo-logo.css", "order-checkout.css", "menu-feedback.css"]
    .map(input => ["menu-runtime.css", input]),
  ["conversion.js", "src/conversion.js"],
  ["bootstrap-v2.js", "src/bootstrap-v2.js"],
  ["bootstrap-v2.js", "src/seasonal-theme.ts"],
  ["seasonal-theme.js", "src/seasonal-theme.ts"],
  ["menu-app.js", "src/menu-app.js"],
  ["menu-feed.js", "src/menu-feed.js"],
  ["menu-feed.js", "src/menu-feed-model.js", "src/menu-feed.js"],
  ["menu-feed.js", "src/menu-feed-order.js", "src/menu-feed.js"],
  ["menu-feed.js", "src/menu-feed-collections.js", "src/menu-feed.js"],
  ["menu-feed.js", "src/menu-feed-viewer-entry.js", "src/menu-feed.js"],
  ["menu-feed-viewer.js", "src/menu-feed-viewer.js"],
  ["menu-feed.js", "src/choice-help-entry.js", "src/menu-feed-collections.js", "src/menu-feed-collections.js"],
  ["menu-app.js", "menu-search-clear.js", "src/menu-app.js"],
  ["menu-app.js", "src/choice-help-entry.js", "src/menu-app.js"],
  ["menu-app.js", "src/order-draft.js", "src/menu-app.js"],
  ["order-storage.js", "src/order-storage.js"],
  ["order-storage.js", "src/order-draft.js", "src/order-storage.js", "src/order-storage.js"],
  ["order-storage.js", "src/order-storage-notice.js", "src/order-storage.js", "src/order-storage.js"],
  ["menu-app.js", "src/menu-actions-loader.js", "src/menu-app.js"],
  ["menu-order-ui.js", "src/menu-order-ui.js"],
  ["menu-order-ui.js", "src/order-draft.js", "src/menu-order-ui.js"],
  ["menu-order-ui.js", "src/menu-pairing.js", "src/menu-order-ui.js"],
  ["menu-order-ui.js", "src/menu-promo-pair.js", "src/menu-order-ui.js"],
  ["menu-family-ui.js", "src/menu-family-ui.js"],
  ["menu-family-ui.js", "src/menu-family.js", "src/menu-family-ui.js"],
  ["menu-family-ui.js", "src/order-draft.js", "src/menu-family.js", "src/menu-family.js"],
  ["menu-combos-ui.js", "src/menu-combos-ui.js"],
  ["menu-combos-ui.js", "src/menu-combos.js", "src/menu-combos-ui.js"],
  ["menu-combos-ui.js", "src/order-draft.js", "src/menu-combos.js", "src/menu-combos.js"],
  ["choice-help.js", "src/choice-help.js"],
  ["choice-help-entry.js", "src/choice-help-entry.js"],
  ["app.js", "analytics.js", "src/app.ts", "src/app.ts"],
  ["menu-pairing.js", "src/menu-pairing-view.js"],
  ["order-checkout.js", "src/order-checkout.js"],
  ["order-checkout.js", "src/order-ticket.js", "src/order-checkout.js", "src/order-checkout.js"],
  ["order-checkout.js", "src/order-ticket-storage.js", "src/order-checkout.js", "src/order-checkout.js"],
  ["order-checkout.js", "src/counter-checkout.js", "src/order-checkout.js", "src/order-checkout.js"],
  ["cashier.js", "src/cashier.js"],
  ["cashier.js", "src/order-ticket.js", "src/cashier.js", "src/cashier.js"],
  ["counter/public/guest.js", "counter/src/guest.js"],
  ["counter/public/guest.js", "counter/src/guest-model.mjs", "counter/src/guest.js", "counter/src/guest.js"],
  ["counter/public/staff.js", "counter/src/staff.js"],
  ["counter/public/staff.js", "counter/src/staff-model.mjs", "counter/src/staff.js", "counter/src/staff.js"],
  ["menu-stability-v2.css", "menu-stability.css"],
  ["final-qa-v2.css", "final-qa.css"],
  ["community-reel-v2.css", "community-reel.css"]
]) {
  // A bundled helper must be imported by an already-reached readable input;
  // a detached intermediate helper cannot retain its own dependencies.
  // Menu stdin deliberately uses emitted-root paths; esbuild entryPoints for
  // checkout/cashier resolve local bundled dependencies beside their source.
  const referenced = !importer || (reachable.has(importer) && fileSet.has(importer) &&
    Array.from(readFileSync(join(ROOT, importer), "utf8").matchAll(/\b(?:import|export)\s+(?:[^'";]+?\s+from\s+)?["']([^"']+)["']/g), match => match[1])
      .some((reference) => candidatePaths(importBase, reference).includes(input)));
  if (reachable.has(runtime) && fileSet.has(input) && referenced) {
    reachable.add(input);
    edges.push({ source: runtime, target: input, kind: "build-source", reference: input });
  }
}

function isRuntimeCandidate(path) {
  if (!RUNTIME_EXTENSIONS.has(extname(path).toLowerCase())) return false;
  if (path.startsWith("scripts/") || path.startsWith(".github/") || path.startsWith("lighthouse/") || path.startsWith("tests/") || path.startsWith("test/") || path.startsWith("e2e/")) return false;
  if (/^counter\/test\/[^/]+\.test\.mjs$/.test(path)) return false;
  if (/(?:^|\/)[^/]+\.config\.(?:js|mjs|cjs)$/i.test(path)) return false;
  return true;
}

const runtimeCandidates = allFiles.filter(isRuntimeCandidate);
const reachableRuntime = runtimeCandidates.filter((path) => reachable.has(path));
const suspiciousRuntime = runtimeCandidates.filter((path) => suspiciousMatches.has(path) && !reachable.has(path));
const provenOrphans = runtimeCandidates.filter((path) => !reachable.has(path) && !suspiciousMatches.has(path));

const report = {
  generatedAt: new Date().toISOString(),
  roots,
  counts: {
    allFiles: allFiles.length,
    runtimeCandidates: runtimeCandidates.length,
    reachableFiles: reachable.size,
    reachableRuntime: reachableRuntime.length,
    suspiciousRuntime: suspiciousRuntime.length,
    provenOrphans: provenOrphans.length,
    unresolvedLiteralReferences: unresolved.length,
    suspiciousReferences: suspicious.length
  },
  reachableRuntime,
  suspiciousRuntime,
  provenOrphans,
  suspiciousReferences: suspicious,
  unresolvedLiteralReferences: unresolved,
  edges
};

mkdirSync(REPORT_DIR, { recursive: true });
writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

console.log(`Dependency graph roots: ${roots.join(", ") || "none"}`);
console.log(`Runtime CSS/JS: ${runtimeCandidates.length}`);
console.log(`Reachable runtime: ${reachableRuntime.length}`);
console.log(`Suspicious runtime: ${suspiciousRuntime.length}`);
console.log(`Proven orphan runtime: ${provenOrphans.length}`);
if (provenOrphans.length) console.log(`PROVEN_ORPHANS\n${provenOrphans.join("\n")}`);
if (suspicious.length) console.log(`SUSPICIOUS_REFERENCES\n${suspicious.map(({ source, template, matches }) => `${source}: ${template} -> ${matches.join(", ") || "no current matches"}`).join("\n")}`);
if (unresolved.length) console.log(`UNRESOLVED_LITERAL_REFERENCES\n${unresolved.map(({ source, reference }) => `${source}: ${reference}`).join("\n")}`);
console.log(`Report: ${toRepoPath(REPORT_PATH)}`);

if (CHECK_MODE && provenOrphans.length) process.exitCode = 1;
