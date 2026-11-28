#!/usr/bin/env node
/* Prüfskript für mirkan-analysis.de
   Aufruf: node scripts/validate-site.js
   Prüft:
   1. interne Links, Bilder, Skripte und Stylesheets aller HTML-Seiten (mit Clean URLs wie auf Vercel),
   2. Sprungmarken (#id) auf derselben und auf anderen Seiten,
   3. dass alle verlinkten PDFs/ZIPs existieren,
   4. Ziele der Weiterleitungen in vercel.json,
   5. keine externen Font-/CDN-Anfragen im Code,
   6. ausgeglichene LaTeX-Trennzeichen \( \) und \[ \] je Seite,
   7. Pflicht-Metadaten (title, description, canonical, og:title).
   Exit-Code 1, wenn ein Fehler gefunden wurde. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];
const warn = [];
const err = (m) => errors.push(m);

const htmlFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const pages = {};
for (const f of htmlFiles) pages[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');

function resolveUrl(u, fromFile) {
  // gibt [Dateipfad, Seite] zurück oder null, wenn extern/irrelevant
  if (/^(https?:|mailto:|tel:|data:|javascript:)/i.test(u)) return null;
  let [p, hash] = u.split('#');
  p = p.split('?')[0];
  if (p === '') return { file: fromFile, hash };
  let abs = p.startsWith('/') ? p : '/' + path.posix.join(path.posix.dirname('/' + fromFile), p);
  try { abs = decodeURIComponent(abs); } catch (e) { /* ungültige Kodierung */ }
  if (abs === '/') return { file: 'index.html', hash };
  const rel = abs.replace(/^\//, '');
  if (fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).isFile()) return { file: rel, hash };
  if (!path.extname(rel) && fs.existsSync(path.join(ROOT, rel + '.html'))) return { file: rel + '.html', hash };
  return { file: null, hash, raw: abs };
}

const idsCache = {};
function idsOf(file) {
  if (!idsCache[file]) {
    const s = pages[file] || '';
    idsCache[file] = new Set([...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  }
  return idsCache[file];
}

let linkCount = 0;
const downloads = new Set();
for (const [f, s] of Object.entries(pages)) {
  if (f === 'maintenance.html') continue;
  // Skripte/JSON nicht als Links lesen
  const markup = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  const refs = [...markup.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1])
    .concat([...markup.matchAll(/\ssrcset="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+/)[0])));
  for (const u of refs) {
    const r = resolveUrl(u, f);
    if (!r) continue;
    linkCount++;
    if (!r.file) { err(`${f}: Ziel fehlt → ${u}`); continue; }
    if (/\.(pdf|zip)$/i.test(r.file)) downloads.add(r.file);
    if (r.hash && r.file.endsWith('.html') && !idsOf(r.file).has(decodeURIComponent(r.hash))) {
      // dynamisch erzeugte Sprungmarken (z. B. #testen) stehen im Markup – sonst Warnung
      warn.push(`${f}: Sprungmarke #${r.hash} in ${r.file} nicht gefunden`);
    }
  }
  // Pflicht-Metadaten
  if (f !== '404.html') {
    for (const [name, re] of [['title', /<title>[^<]+<\/title>/], ['description', /<meta name="description" content="[^"]{20,}"/], ['canonical', /<link rel="canonical" href="https:\/\/www\.mirkan-analysis\.de[^"]*"/], ['og:title', /<meta property="og:title"/]]) {
      if (!re.test(s)) err(`${f}: ${name} fehlt`);
    }
  }
  // LaTeX-Trennzeichen
  const count = (re) => (s.match(re) || []).length;
  const o = count(/\\\(/g), c = count(/\\\)/g), ob = count(/\\\[/g), cb = count(/\\\]/g);
  if (o !== c) err(`${f}: \\( und \\) nicht ausgeglichen (${o} gegen ${c})`);
  if (ob !== cb) warn.push(`${f}: \\[ und \\] nicht ausgeglichen (${ob} gegen ${cb}) – kann in Matrizen-Zeilenumbrüchen \\\\[...] legitim sein`);
}

// Weiterleitungen
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const r of vercel.redirects || []) {
  if (/^https?:/.test(r.destination) || r.destination.includes(':')) continue;
  const t = resolveUrl(r.destination, 'index.html');
  if (!t || !t.file) err(`vercel.json: Weiterleitung ${r.source} → ${r.destination} zeigt ins Leere`);
}

// Externe Font-/CDN-Anfragen
const EXT = /(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|use\.typekit\.net|mathjax|polyfill\.io)/i;
const codeFiles = htmlFiles.map((f) => f)
  .concat(fs.readdirSync(path.join(ROOT, 'assets/css')).map((f) => 'assets/css/' + f))
  .concat(fs.readdirSync(path.join(ROOT, 'assets/js')).map((f) => 'assets/js/' + f))
  .concat(['sw.js']);
for (const f of codeFiles) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const m = s.match(EXT);
  if (m) err(`${f}: externe Anfrage an ${m[1]}`);
  if (/<link[^>]+href="https?:\/\/[^"]+\.(css|woff2?)"/i.test(s) || /<script[^>]+src="https?:\/\//i.test(s)) err(`${f}: externes Stylesheet/Skript eingebunden`);
}

// Ergebnis
console.log(`Seiten: ${htmlFiles.length} · geprüfte interne Verweise: ${linkCount} · verlinkte Downloads: ${downloads.size} · Weiterleitungen: ${(vercel.redirects || []).length}`);
warn.forEach((w) => console.log('Hinweis: ' + w));
if (errors.length) {
  errors.forEach((e) => console.log('FEHLER: ' + e));
  console.log(`\n${errors.length} Fehler gefunden.`);
  process.exit(1);
}
console.log('\nAlles in Ordnung – keine Fehler gefunden.');
