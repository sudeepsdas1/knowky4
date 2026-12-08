// Downloads the real photos for every fact card and topic from Wikipedia / Wikimedia Commons,
// shrinks them, and packs them into the app (www/img/wiki) so they work offline.
// Runs automatically on GitHub during the APK build. It never fails the build: if a picture
// can't be downloaded, the app tries to load it online instead, or shows a coloured placeholder.
//
// Run locally (needs internet):  node scripts/fetch-images.mjs

import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const OUT_DIR = path.join(WWW, "img", "wiki");
const MANIFEST = path.join(WWW, "js", "image-manifest.js");
const API = "https://en.wikipedia.org/w/api.php";
const UA = "KnowkyAppBuild/1.0 (kids general-knowledge app; built with GitHub Actions)";
const THUMB_WIDTH = 960;   // a standard Wikimedia thumbnail size
const OUT_WIDTH = 800;     // final width inside the app
const CONCURRENCY = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadData() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const f of ["data-facts.js", "data-questions.js"]) {
    vm.runInContext(await fs.readFile(path.join(WWW, "js", f), "utf8"), ctx);
  }
  const titles = new Set();
  for (const list of Object.values(ctx.window.KNOWKY_FACT_TOPICS)) list.forEach((f) => titles.add(f[0]));
  for (const t of ctx.window.KNOWKY_TOPICS) if (t.cover) titles.add(t.cover);
  return [...titles];
}

async function getJSON(params, tries = 4) {
  const url = API + "?" + new URLSearchParams({ format: "json", formatversion: "2", ...params });
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.ok) return await res.json();
      console.warn(`  API ${res.status}, retrying…`);
    } catch (e) { console.warn("  API error:", e.message); }
    await sleep(1500 * (i + 1));
  }
  return null;
}

async function getBytes(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 404) return null;
      console.warn(`  download ${res.status}, retrying…`);
    } catch (e) { console.warn("  download error:", e.message); }
    await sleep(2000 * (i + 1));
  }
  return null;
}

function resolveTitle(title, query) {
  let t = title;
  for (const n of query.normalized || []) if (n.from === t) t = n.to;
  for (const r of query.redirects || []) if (r.from === t) t = r.to;
  return t;
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ").trim();
}

function slug(title) {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "img";
  return base + "-" + crypto.createHash("md5").update(title).digest("hex").slice(0, 6);
}

async function main() {
  const titles = await loadData();
  console.log(`Knowky: fetching pictures for ${titles.length} articles…`);
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1) Find the main picture of each article (50 at a time)
  const found = {}; // title -> { src, file }
  for (let i = 0; i < titles.length; i += 50) {
    const chunk = titles.slice(i, i + 50);
    const j = await getJSON({ action: "query", prop: "pageimages", piprop: "thumbnail|name", pithumbsize: String(THUMB_WIDTH), redirects: "1", titles: chunk.join("|") });
    if (!j || !j.query) {
      if (i === 0) { console.warn("Wikipedia can't be reached right now; the app will load pictures online instead."); break; }
      continue;
    }
    const pages = Object.fromEntries((j.query.pages || []).map((p) => [p.title, p]));
    for (const t of chunk) {
      const p = pages[resolveTitle(t, j.query)];
      if (p && p.thumbnail && p.thumbnail.source) found[t] = { src: p.thumbnail.source, file: p.pageimage };
    }
    await sleep(300);
  }
  console.log(`  ${Object.keys(found).length} articles have a picture`);

  // 2) Look up who made each picture and its licence (for the credit line)
  const credits = {};
  const files = [...new Set(Object.values(found).map((f) => f.file).filter(Boolean))];
  for (let i = 0; i < files.length; i += 50) {
    const chunk = files.slice(i, i + 50).map((f) => "File:" + f);
    const j = await getJSON({ action: "query", prop: "imageinfo", iiprop: "extmetadata", iiextmetadatafilter: "Artist|LicenseShortName", titles: chunk.join("|") });
    if (!j || !j.query) continue;
    const pages = Object.fromEntries((j.query.pages || []).map((p) => [p.title, p]));
    for (const name of chunk) {
      const p = pages[resolveTitle(name, j.query)];
      const meta = p && p.imageinfo && p.imageinfo[0] && p.imageinfo[0].extmetadata;
      if (!meta) continue;
      const artist = stripHtml(meta.Artist && meta.Artist.value).slice(0, 60);
      const lic = stripHtml(meta.LicenseShortName && meta.LicenseShortName.value);
      credits[name.slice(5)] = [artist, lic].filter(Boolean).join(" · ") || "Wikimedia Commons";
    }
    await sleep(300);
  }

  // 3) Download, shrink and save
  let sharp = null;
  try { sharp = (await import("sharp")).default; } catch (e) { console.warn("  sharp not available, saving original thumbnails"); }
  const manifest = {};
  const queue = Object.entries(found);
  let done = 0, failed = 0;
  async function worker() {
    while (queue.length) {
      const [title, info] = queue.shift();
      try {
        let ext = sharp ? ".webp" : (path.extname(new URL(info.src).pathname).toLowerCase() || ".jpg");
        const name = slug(title) + ext;
        const dest = path.join(OUT_DIR, name);
        let exists = false;
        try { await fs.access(dest); exists = true; } catch (e) { /* not yet */ }
        if (!exists) {
          const bytes = await getBytes(info.src);
          if (!bytes) { failed++; continue; }
          let out = bytes;
          if (sharp) {
            try { out = await sharp(bytes).rotate().resize({ width: OUT_WIDTH, withoutEnlargement: true }).webp({ quality: 74 }).toBuffer(); }
            catch (e) { out = bytes; }
          }
          await fs.writeFile(dest, out);
          await sleep(120);
        }
        manifest[title] = { src: "img/wiki/" + name, credit: credits[info.file] || "Wikimedia Commons" };
        done++;
      } catch (e) { failed++; console.warn("  failed:", title, e.message); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  await fs.writeFile(MANIFEST, "// Generated by scripts/fetch-images.mjs during the build.\nwindow.KNOWKY_IMAGES = " + JSON.stringify(sorted, null, 1) + ";\n");
  const missing = titles.filter((t) => !manifest[t]);
  console.log(`Knowky: ${done} pictures ready, ${failed} failed, ${missing.length} without a picture.`);
  if (missing.length) console.log("  No picture for: " + missing.join(", "));
}

main().catch((e) => { console.error("Picture download skipped:", e); process.exit(0); });
