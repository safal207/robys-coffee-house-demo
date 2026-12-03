import { existsSync, readFileSync, statSync } from "node:fs";

const profile = JSON.parse(readFileSync("qa/business-profile.json", "utf8"));
const dashboard = JSON.parse(readFileSync("qa/regression-dashboard.json", "utf8"));
const pages = [
  { file: "index.html", url: profile.siteUrl, type: "CafeOrCoffeeShop" },
  { file: "menu.html", url: profile.menuUrl, type: "Menu" }
].map((page) => ({ ...page, html: readFileSync(page.file, "utf8") }));

function assert(condition, id, message) {
  if (!condition) throw new Error(`[${id}] ${message}`);
}

function dashboardGate(id, minimumAssertions) {
  const contract = dashboard.contracts?.find((item) => item.id === id);
  assert(contract, id, "Missing dashboard contract");
  assert(contract.status === "gated", id, "Contract must remain gated");
  assert(contract.owner === "QA", id, "Contract owner must remain QA");
  assert(Array.isArray(contract.assertions) && contract.assertions.length >= minimumAssertions, id, "Dashboard assertions are incomplete");
}

function attributes(tag) {
  const result = {};
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(["'])(.*?)\2/gs)) {
    result[match[1].toLowerCase()] = match[3];
  }
  return result;
}

function oneValue(values, id, label) {
  assert(values.length === 1, id, `${label}: expected exactly one, found ${values.length}`);
  return values[0];
}

function meta(html, key, attribute = "name") {
  const values = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => attributes(match[0]))
    .filter((item) => item[attribute] === key)
    .map((item) => item.content)
    .filter((value) => typeof value === "string");
  return oneValue(values, "SEO-001", `${attribute}=${key}`);
}

function canonical(html) {
  const values = Array.from(html.matchAll(/<link\b[^>]*>/gi), (match) => attributes(match[0]))
    .filter((item) => item.rel === "canonical")
    .map((item) => item.href)
    .filter((value) => typeof value === "string");
  return oneValue(values, "SEO-001", "canonical");
}

function title(html) {
  const values = Array.from(html.matchAll(/<title>([^<]+)<\/title>/gi), (match) => match[1]);
  return oneValue(values, "SEO-001", "title");
}

function structuredData(html, expectedType) {
  const values = Array.from(html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi), (match) => match[1]);
  const raw = oneValue(values, "SEO-001", "JSON-LD");
  const data = JSON.parse(raw);
  assert(data["@context"] === "https://schema.org", "SEO-001", "JSON-LD context changed");
  assert(data["@type"] === expectedType, "SEO-001", `JSON-LD type must be ${expectedType}`);
  return data;
}

for (const page of pages) {
  const pageTitle = title(page.html).trim();
  const description = meta(page.html, "description").trim();
  assert(pageTitle.length >= 20 && pageTitle.length <= 65, "SEO-001", `${page.file} title length is ${pageTitle.length}`);
  assert(description.length >= 55 && description.length <= 180, "SEO-001", `${page.file} description length is ${description.length}`);
  assert(meta(page.html, "robots").includes("index,follow"), "SEO-001", `${page.file} robots directive changed`);
  assert(canonical(page.html) === page.url, "SEO-001", `${page.file} canonical URL changed`);
  assert(meta(page.html, "og:url", "property") === page.url, "SEO-001", `${page.file} og:url changed`);
  assert(meta(page.html, "og:site_name", "property") === profile.name, "SEO-001", `${page.file} og:site_name changed`);
  assert(meta(page.html, "og:locale", "property") === "tr_TR", "SEO-001", `${page.file} og:locale changed`);
  assert(meta(page.html, "og:image", "property") === profile.imageUrl, "SEO-001", `${page.file} og:image changed`);
  assert(meta(page.html, "og:image:alt", "property").includes(profile.name), "SEO-001", `${page.file} og:image:alt changed`);
  assert(meta(page.html, "twitter:card") === "summary_large_image", "SEO-001", `${page.file} Twitter card changed`);
  assert(meta(page.html, "twitter:image") === profile.imageUrl, "SEO-001", `${page.file} Twitter image changed`);
  assert(meta(page.html, "twitter:image:alt").includes(profile.name), "SEO-001", `${page.file} Twitter image alt changed`);
  structuredData(page.html, page.type);
}

const landingData = structuredData(pages[0].html, "CafeOrCoffeeShop");
assert(landingData.name === profile.name, "CONTENT-001", "Structured business name changed");
assert(landingData.url === profile.siteUrl && landingData.hasMenu === profile.menuUrl, "CONTENT-001", "Structured page URLs changed");
assert(landingData.image === profile.imageUrl, "CONTENT-001", "Structured image changed");
assert(landingData.address?.streetAddress === profile.streetAddress, "CONTENT-001", "Structured street address changed");
assert(landingData.address?.addressLocality === profile.locality, "CONTENT-001", "Structured locality changed");
assert(landingData.address?.addressRegion === profile.region, "CONTENT-001", "Structured region changed");
assert(landingData.address?.addressCountry === profile.country, "CONTENT-001", "Structured country changed");
const hours = landingData.openingHoursSpecification?.[0];
assert(hours?.opens === profile.opens && hours?.closes === profile.closes, "CONTENT-001", "Structured opening hours changed");
assert(landingData.sameAs?.includes(profile.instagramUrl), "CONTENT-001", "Structured Instagram changed");
// The signed owner profile remains immutable. The candidate public Place ID
// only enriches routing; it must preserve every canonical query parameter.
const publicPlaceId = "ChIJpdkfSnH13BQRAEJUSGpYxNg";
assert(profile.mapUrl.endsWith("&travelmode=driving"), "CONTENT-001", "Canonical owner route contract changed");
const enrichedMapUrl = profile.mapUrl.replace("&travelmode=driving", `&destination_place_id=${publicPlaceId}&travelmode=driving`);
assert(landingData.hasMap === enrichedMapUrl, "CONTENT-001", "Structured map URL must preserve signed destination and intended Place ID");

const landingHtml = pages[0].html;
assert(landingHtml.includes(profile.streetAddress), "CONTENT-001", "Visible street address disappeared");
assert(landingHtml.includes(`${profile.locality} / ${profile.region}`), "CONTENT-001", "Visible locality/region disappeared");
assert((landingHtml.match(new RegExp(profile.displayHours.replace(/[.*+?^${}()|[\]\\]/g, "\\assert(landingData.hasMap === profile.mapUrl, "CONTENT-001", "Structured map URL changed");

const landingHtml = pages[0].html;
assert(landingHtml.includes(profile.streetAddress), "CONTENT-001", "Visible street address disappeared");
assert(landingHtml.includes(`${profile.locality} / ${profile.region}`), "CONTENT-001", "Visible locality/region disappeared");
assert((landingHtml.match(new RegExp(profile.displayHours.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 3, "CONTENT-001", "Opening hours are not visible in all key locations");
assert(landingHtml.includes(profile.instagramHandle), "CONTENT-001", "Visible Instagram handle disappeared");
assert((`${pages[0].html}\n${pages[1].html}`.match(new RegExp(profile.instagramUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 3, "CONTENT-001", "Instagram destination count regressed");
assert((`${pages[0].html}\n${pages[1].html}`.match(new RegExp(profile.mapUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 4, "CONTENT-001", "Map destination count regressed");"), "g")) ?? []).length >= 3, "CONTENT-001", "Opening hours are not visible in all key locations");
assert(landingHtml.includes(profile.instagramHandle), "CONTENT-001", "Visible Instagram handle disappeared");
assert((`${pages[0].html}\n${pages[1].html}`.match(new RegExp(profile.instagramUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\assert(landingData.hasMap === profile.mapUrl, "CONTENT-001", "Structured map URL changed");

const landingHtml = pages[0].html;
assert(landingHtml.includes(profile.streetAddress), "CONTENT-001", "Visible street address disappeared");
assert(landingHtml.includes(`${profile.locality} / ${profile.region}`), "CONTENT-001", "Visible locality/region disappeared");
assert((landingHtml.match(new RegExp(profile.displayHours.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 3, "CONTENT-001", "Opening hours are not visible in all key locations");
assert(landingHtml.includes(profile.instagramHandle), "CONTENT-001", "Visible Instagram handle disappeared");
assert((`${pages[0].html}\n${pages[1].html}`.match(new RegExp(profile.instagramUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 3, "CONTENT-001", "Instagram destination count regressed");
assert((`${pages[0].html}\n${pages[1].html}`.match(new RegExp(profile.mapUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length >= 4, "CONTENT-001", "Map destination count regressed");"), "g")) ?? []).length >= 3, "CONTENT-001", "Instagram destination count regressed");
const mapReferences = `${pages[0].html}\n${pages[1].html}`.replaceAll("&amp;", "&");
assert(mapReferences.split(enrichedMapUrl).length - 1 >= 4, "CONTENT-001", "Map destination count regressed");

for (const file of ["index.html", "menu.html", "404.html", "offline.html", "error-pages.js", "robots.txt", "sitemap.xml", ".nojekyll"]) {
  assert(existsSync(file) && statSync(file).isFile(), "DEPLOY-001", `Missing deploy file ${file}`);
}
const buildMarkers = pages.map((page) => meta(page.html, "robys-build"));
assert(new Set(buildMarkers).size === 1, "DEPLOY-001", "Landing and menu build markers differ");
for (const page of pages) {
  assert(!/(?:localhost|127\.0\.0\.1|file:\/\/)/i.test(page.html), "DEPLOY-001", `${page.file} contains a development URL`);
  assert(!/(?:href|src|poster)=["']\/(?!\/)/i.test(page.html), "DEPLOY-001", `${page.file} contains a root-relative asset URL unsafe for project Pages`);
}
const robots = readFileSync("robots.txt", "utf8");
assert(robots.includes("User-agent: *") && robots.includes("Allow: /"), "DEPLOY-001", "robots.txt policy changed");
assert(robots.includes(`${profile.siteUrl}sitemap.xml`), "DEPLOY-001", "robots.txt sitemap URL changed");
const sitemap = readFileSync("sitemap.xml", "utf8");
assert(sitemap.includes(`<loc>${profile.siteUrl}</loc>`), "DEPLOY-001", "Landing missing from sitemap");
assert(sitemap.includes(`<loc>${profile.menuUrl}</loc>`), "DEPLOY-001", "Menu missing from sitemap");
const notFound = readFileSync("404.html", "utf8");
assert(meta(notFound, "robots").split(",").map((token) => token.trim().toLowerCase()).includes("noindex"), "DEPLOY-001", "404 page must remain noindex");
const projectPath = new URL(profile.siteUrl).pathname;
for (const [file, html] of [["404.html", notFound], ["offline.html", readFileSync("offline.html", "utf8")]]) {
  assert(meta(html, "robots").split(",").map(token => token.trim().toLowerCase()).includes("noindex"), "DEPLOY-001", file + " must be noindex");
  assert(html.includes(`href="${projectPath}menu.html"`) && html.includes(`href="${projectPath}"`), "DEPLOY-001", file + " recovery links must target this project");
  assert(html.includes(`src="${projectPath}error-pages.js"`), "DEPLOY-001", file + " local error script missing");
  for (const lang of ["tr", "en", "ru"]) assert(html.includes(`data-error-lang="${lang}"`), "DEPLOY-001", file + " missing " + lang);
}
assert(notFound.includes("404 · NOT FOUND"), "DEPLOY-001", "404 must not be presented as offline");
assert(readFileSync("offline.html", "utf8").includes("OFFLINE · ROBY'S"), "DEPLOY-001", "Offline page must remain distinct");

for (const [id, minimum] of [["SEO-001", 8], ["CONTENT-001", 7], ["DEPLOY-001", 7]]) dashboardGate(id, minimum);

console.log("✅ SEO-001 gated: metadata, social cards and JSON-LD are consistent.");
console.log("✅ CONTENT-001 gated: visible and structured business details match the canonical profile.");
console.log("✅ DEPLOY-001 gated: the GitHub Pages artifact layout is project-path safe.");