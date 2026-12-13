// MoveRestore company letterhead ("Split header", design 3 of the six drawn
// in December 2026), as a reusable A4 PDF template.
//
// It holds the design only: the header, the footer band, the page margins and
// the print styles for the building blocks a legal or formal document uses
// (title block, reference grid, numbered clauses, tables, notes, signature and
// witness lines, fill-in fields, a stamp-paper box). The words of any document
// live elsewhere; pass them in as an HTML body.
//
//   node docs/legal/letterhead/letterhead.mjs <body.html> <out.pdf> [--ref MRP/LGL/X1] [--version "Draft 1.0"] [--date "13 December 2026"]
//
// See README.md beside this file.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");

export const BRAND = {
  name: "MoveRestore Physiotherapy",
  tagline: "MOVE BETTER • LIVE BRIGHTER",
  phone: "+91 82772 04388",
  email: "hello@moverestorephysio.com",
  web: "www.moverestorephysio.com",
  grievanceOfficer: "Nitheesh M",
  grievanceEmail: "grievance@moverestorephysio.com",
  // Blank until the company facts in src/lib/legal/legalFacts.ts are filled in.
  office: "[Registered office address]",
  registration: "[CIN / GSTIN]",
};

export const COLOURS = {
  teal: "#0f766e",
  ink: "#1e293b",
  body: "#334155",
  muted: "#64748b",
  rule: "#e2e8f0",
  bandText: "#e2e8f0",
  bandMuted: "#94a3b8",
  pageNumber: "#5eead4",
};

// The page box: the header and footer sit inside these margins.
export const PDF_MARGIN = { top: "112px", bottom: "78px", left: "62px", right: "62px" };

const dataUri = (path, type) => `data:${type};base64,${readFileSync(path).toString("base64")}`;
const LOGO = dataUri(resolve(ROOT, "public/brand/moverestore-mark.png"), "image/png");
const INTER = dataUri(resolve(ROOT, "src/app/fonts/inter-latin-var.woff2"), "font/woff2");
const JAKARTA = dataUri(resolve(ROOT, "src/app/fonts/plus-jakarta-sans-latin-var.woff2"), "font/woff2");

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Header and footer templates print in their own context, so each carries its
// fonts and inline styles.
const FONT_FACE = `@font-face{font-family:Inter;src:url(${INTER}) format("woff2");font-weight:100 900}
@font-face{font-family:"Plus Jakarta Sans";src:url(${JAKARTA}) format("woff2");font-weight:200 800}`;

const C = COLOURS;

export function headerTemplate(brand = BRAND) {
  return `<style>${FONT_FACE}</style>
<div style="width:100%;margin:0 46px;padding:26px 0 0;font-family:Inter,sans-serif;-webkit-print-color-adjust:exact;">
<div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:11px;border-bottom:2.5px solid ${C.teal};">
<div style="display:flex;align-items:center;gap:9px;"><img src="${LOGO}" style="width:34px;height:34px;">
<div><div style="font-family:'Plus Jakarta Sans',Inter,sans-serif;font-weight:700;font-size:15px;color:${C.ink};line-height:1.1;">${esc(brand.name)}</div>
<div style="font-size:7px;font-weight:600;letter-spacing:.22em;color:${C.teal};margin-top:3px;">${esc(brand.tagline)}</div></div></div>
<div style="text-align:right;font-size:8px;line-height:1.5;color:${C.body};padding-left:12px;border-left:1px solid ${C.rule};">${esc(brand.phone)}<br>${esc(brand.email)}<br><span style="color:${C.teal};font-weight:600;">${esc(brand.web)}</span></div>
</div></div>`;
}

export function footerTemplate({ ref = "", version = "", date = "" } = {}, brand = BRAND) {
  const tail = [ref, [version, date].filter(Boolean).join(" · ")].filter(Boolean).map((x) => " · " + esc(x)).join("");
  return `<style>${FONT_FACE}</style>
<div style="width:100%;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:Inter,sans-serif;">
<div style="height:3.5px;background:${C.teal};"></div>
<div style="background:${C.ink};padding:9px 46px 10px;display:flex;justify-content:space-between;align-items:center;">
<div style="font-size:7px;line-height:1.55;color:${C.bandText};">Regd. office: ${esc(brand.office)} · ${esc(brand.registration)}<br><span style="color:${C.bandMuted};">Grievance Officer: ${esc(brand.grievanceOfficer)} · ${esc(brand.grievanceEmail)}${tail}</span></div>
<div style="font-size:7.5px;font-weight:600;color:${C.pageNumber};white-space:nowrap;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>
</div></div>`;
}

// Print styles for the document body. Class names are the building blocks
// listed in README.md.
export const BODY_CSS = `${FONT_FACE}
@page{size:A4}
*{box-sizing:border-box}
html,body{margin:0}
body{font-family:Inter,sans-serif;font-size:10.5pt;line-height:1.55;color:${C.body};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.kind{font-size:8pt;font-weight:600;letter-spacing:.16em;color:${C.teal}}
h1{font-family:'Plus Jakarta Sans',Inter,sans-serif;font-weight:700;font-size:18pt;line-height:1.2;color:${C.ink};margin:4px 0;text-transform:uppercase;letter-spacing:.03em}
.sub{color:${C.muted};font-size:10pt;margin:0 0 12px}
.meta{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid ${C.rule};border-radius:6px;margin:0 0 18px}
.meta div{padding:7px 10px;border-left:1px solid ${C.rule}}
.meta div:first-child{border-left:0}
.meta b{display:block;font-size:7pt;letter-spacing:.12em;color:${C.muted};font-weight:600}
.meta span{font-size:9pt;color:${C.ink};font-weight:600}
h2{font-family:'Plus Jakarta Sans',Inter,sans-serif;font-size:11.5pt;color:${C.ink};margin:18px 0 6px;break-after:avoid}
p{margin:0 0 9px;text-align:justify;hyphens:auto}
ul,ol{margin:0 0 10px;padding-left:22px}
li{margin:0 0 4px}
.cl{display:grid;grid-template-columns:30px 1fr;margin:0 0 9px;break-inside:avoid}
.cl .n{font-weight:700;color:${C.teal}}
.cl p{margin:0}
.cl strong{color:${C.ink}}
table{width:100%;border-collapse:collapse;margin:4px 0 14px;font-size:9pt}
th{text-align:left;font-weight:600;color:${C.ink};border-top:1px solid ${C.muted};border-bottom:1px solid ${C.muted};padding:6px 8px}
td{border-bottom:1px solid ${C.rule};padding:6px 8px;vertical-align:top}
tr{break-inside:avoid}
.note{border:1px solid #f59e0b;background:#fffbeb;color:#78350f;border-radius:6px;padding:8px 12px;font-size:9pt;margin:6px 0 14px;break-inside:avoid}
.sig{display:flex;gap:36px;margin:22px 0 6px;break-inside:avoid}
.sig>div{flex:1}
.sig .line{height:52px;border-bottom:1px solid ${C.muted}}
.sig .who{font-weight:600;color:${C.ink};margin-top:6px}
.sig .role{font-size:8.5pt;color:${C.muted}}
.wit{display:flex;gap:36px;margin:16px 0 10px;break-inside:avoid;font-size:9pt}
.wit>div{flex:1}
.wit .line{height:40px;border-bottom:1px solid ${C.muted}}
.fields{margin:12px 0;break-inside:avoid}
.fields div{display:flex;gap:10px;align-items:flex-end;margin:0 0 12px;font-size:9.5pt}
.fields b{font-weight:600;color:${C.ink};white-space:nowrap}
.fields i{flex:1;border-bottom:1px dotted ${C.muted};height:16px}
.stamp{border:1.5px dashed ${C.muted};border-radius:6px;height:150px;display:flex;align-items:center;justify-content:center;color:${C.muted};font-size:9pt;text-align:center;margin:0 0 18px}
.page-break{break-before:page}`;

// A full HTML page around a body fragment. A body that is already a whole
// document (has <html>) gets the styles injected into its <head>.
export function wrapBody(body, title = BRAND.name) {
  if (/<html[\s>]/i.test(body)) return body.replace(/<head([^>]*)>/i, `<head$1><style>${BODY_CSS}</style>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${BODY_CSS}</style></head><body>\n${body}\n</body></html>`;
}

// Render one body to an A4 PDF on the letterhead. `page` is a Playwright page.
export async function renderPdf(page, { body, out, ref, version, date, title }) {
  await page.setContent(wrapBody(body, title), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: out,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: headerTemplate(),
    footerTemplate: footerTemplate({ ref, version, date }),
    margin: PDF_MARGIN,
  });
}

async function main(argv) {
  const [input, output, ...rest] = argv;
  if (!input || !output) {
    console.error('usage: node docs/legal/letterhead/letterhead.mjs <body.html> <out.pdf> [--ref X] [--version "Draft 1.0"] [--date "13 December 2026"]');
    process.exit(2);
  }
  const opt = {};
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, "")] = rest[i + 1];
  const { chromium } = await import("playwright");
  // The cloud container's Chromium; elsewhere Playwright's own install.
  const executablePath = process.env.LETTERHEAD_CHROMIUM || (await exists("/opt/pw-browsers/chromium")) || undefined;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    const page = await browser.newPage();
    await renderPdf(page, { body: readFileSync(input, "utf8"), out: output, ...opt });
    console.log(output);
  } finally {
    await browser.close();
  }
}

async function exists(p) {
  const { access } = await import("node:fs/promises");
  try {
    await access(p);
    return p;
  } catch {
    return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
