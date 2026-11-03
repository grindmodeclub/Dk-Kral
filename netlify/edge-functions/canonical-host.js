// Presmeruje *.netlify.app 301 na kanonickú doménu (až keď doména servíruje tento web) a odstráni reklamné značky Netlify. Vzor: okprofiokna.sk.

const SITE_URL = "https://dkkral.cz";
const NETLIFY_HOST = "dk-kral.netlify.app";

const PROMO_COMMENT = /<!--\s*This site is hosted on Netlify\.[\s\S]*?-->\s*/g;
const PROMO_META = /<meta\s+name="(?:hosting-provider|netlify-deploy)"[^>]*>\s*/gi;

const LIVE_TTL = 60 * 60 * 1000;
const RETRY_TTL = 2 * 60 * 1000;
let domain = { live: false, checkedAt: 0 };

async function domainIsLive() {
  const age = Date.now() - domain.checkedAt;
  if (age < (domain.live ? LIVE_TTL : RETRY_TTL)) return domain.live;
  domain = { live: false, checkedAt: Date.now() };
  try {
    const response = await fetch(`${SITE_URL}/robots.txt`, { redirect: "manual", signal: AbortSignal.timeout(1500) });
    const text = response.ok ? await response.text() : "";
    domain.live = text.includes(`Sitemap: ${SITE_URL}/sitemap.xml`);
  } catch {
    domain.live = false;
  }
  return domain.live;
}

export default async (request, context) => {
  const url = new URL(request.url);
  if (url.hostname === NETLIFY_HOST && (request.method === "GET" || request.method === "HEAD") && (await domainIsLive())) {
    return Response.redirect(`${SITE_URL}${url.pathname}${url.search}`, 301);
  }

  const response = await context.next();
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html") || response.status === 304 || !response.body) return response;

  const html = await response.text();
  const cleaned = html.replace(PROMO_COMMENT, "").replace(PROMO_META, "");
  const headers = new Headers(response.headers);
  headers.delete("netlify-hosting");
  headers.delete("content-length");
  return new Response(cleaned, { status: response.status, statusText: response.statusText, headers });
};

export const config = {
  path: "/*",
  excludedPath: ["/api/*", "/.netlify/*", "/assets/*", "/images/*", "/*.png", "/*.jpg", "/*.webp", "/*.xml", "/*.txt", "/*.json"],
};
