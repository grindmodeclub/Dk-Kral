// Kontrola SEO/GEO po prerendri (podľa okprofiokna.sk). Build padne, keď niečo nesedí.
// Použitie v prerendri: import { checkPage, checkDist } from "./seo-check.mjs";
//   checkPage("/kontakt", html, { siteUrl: "https://domena.sk" })  -> vráti zoznam problémov
//   await checkDist("dist", { siteUrl, pages: [["/", "index.html"], ...] })  -> process.exit(1) pri chybe
import fs from "node:fs";
import path from "node:path";

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;
export const AI_AGENTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "PerplexityBot", "Perplexity-User", "Google-Extended"];
const FORBIDDEN = [/[a-z0-9-]+\.netlify\.app/i, /\[(?:IČO|sídlo|doplniť|TODO)\]/i, /lorem ipsum/i];

const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const textOf = (h) => decode(h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const metaContent = (h, key, val) => { const t = [...h.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((t) => new RegExp(`${key}\\s*=\\s*["']${val}["']`, "i").test(t)); return t ? decode((t.match(/content\s*=\s*"([^"]*)"/i) || t.match(/content\s*=\s*'([^']*)'/i) || [])[1] || "") : null; };

export function checkPage(route, html, { siteUrl, noindex = false, minText = 200, needLd = true } = {}) {
  const p = [];
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim();
  const desc = metaContent(html, "name", "description");
  const body = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [, html])[1];
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textOf(m[1]));
  const text = textOf(body);
  if (!title) p.push("chýba title"); else if (title.length > TITLE_MAX) p.push(`title ${title.length} znakov (max ${TITLE_MAX}): ${title}`);
  if (!desc) p.push("chýba description"); else if (desc.length > DESCRIPTION_MAX) p.push(`description ${desc.length} znakov (max ${DESCRIPTION_MAX})`);
  if (h1.length !== 1) p.push(`H1: ${h1.length}, má byť 1`);
  if (text.length < minText) p.push(`málo textu v HTML (${text.length} znakov)`);
  if (!/<html[^>]*\blang="(sk|cs|de|en)/i.test(html)) p.push("chýba <html lang>");
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]); } catch (e) { p.push(`nevalidný JSON-LD: ${e.message}`); }
  }
  if (!noindex) {
    if (needLd && !/application\/ld\+json/i.test(html)) p.push("chýba JSON-LD");
    const can = (html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i) || html.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical/i) || [])[1];
    const want = `${siteUrl}${route === "/" ? "/" : route}`;
    if (!can) p.push("chýba canonical");
    else if (can.replace(/\/$/, "") !== want.replace(/\/$/, "")) p.push(`canonical ${can}, čakám ${want}`);
    for (const og of ["og:title", "og:description", "og:image", "og:url"]) if (!metaContent(html, "property", og)) p.push(`chýba ${og}`);
    const img = metaContent(html, "property", "og:image"); if (img && !/^https?:\/\//.test(img)) p.push("og:image nie je absolútna URL");
  } else if (!/<meta[^>]*name=["']robots["'][^>]*noindex/i.test(html)) p.push("má byť noindex");
  for (const f of FORBIDDEN) if (f.test(html.replace(/<script[^>]*src=[^>]*>/gi, ""))) p.push(`zakázaný text ${f}`);
  return p;
}

export function checkFiles(dist, siteUrl) {
  const p = [];
  const read = (f) => { try { return fs.readFileSync(path.join(dist, f), "utf8"); } catch { return null; } };
  const robots = read("robots.txt");
  if (!robots) p.push("chýba robots.txt");
  else {
    for (const a of AI_AGENTS) if (!new RegExp(`^User-agent:\\s*${a}\\s*$`, "im").test(robots)) p.push(`robots.txt: chýba ${a}`);
    if (!robots.includes(`Sitemap: ${siteUrl}/sitemap.xml`)) p.push(`robots.txt: chýba Sitemap: ${siteUrl}/sitemap.xml`);
  }
  const sm = read("sitemap.xml");
  if (!sm || !sm.includes("<urlset")) p.push("chýba sitemap.xml");
  else for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) if (!m[1].startsWith(siteUrl)) p.push(`sitemap: cudzia adresa ${m[1]}`);
  const llms = read("llms.txt");
  if (!llms || llms.trim().length < 100) p.push("chýba llms.txt");
  return p;
}

// pages: [[route, súbor v dist, {noindex}]]
export function checkDist(dist, { siteUrl, pages, minText, needLd }) {
  const all = [];
  for (const [route, file, o = {}] of pages) {
    const html = fs.readFileSync(path.join(dist, file), "utf8");
    checkPage(route, html, { siteUrl, minText, needLd, ...o }).forEach((x) => all.push(`${route}: ${x}`));
  }
  checkFiles(dist, siteUrl).forEach((x) => all.push(x));
  if (all.length) {
    console.error(`\nSEO KONTROLA ZLYHALA (${all.length}):\n- ${all.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`SEO kontrola ok: ${pages.length} stránok, robots/sitemap/llms.txt v poriadku.`);
}
