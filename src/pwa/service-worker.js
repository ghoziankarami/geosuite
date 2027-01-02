// Copyright (c) 2026 Orebit (Ghozian Islam Karami). SPDX-License-Identifier: AGPL-3.0-only
// Orebit GeoSuite service worker — makes the web build an installable,
// fully offline app (macOS: Safari "Add to Dock" or Chrome/Edge "Install";
// also Linux, ChromeOS, Windows). Source of truth: src/pwa/ (copied to dist/ by
// build/build.mjs and to the web root by deploy-geosuite.py).
//
// Replaces obsidian-system/.../_meta/service-worker.js (2026-09-25), which
// cached the module pages under their pre-2026-08 URLs (/try-p2/, /try-p3/)
// and so never cached Core/Assay/Resource at all: "offline" only held for the
// vendor libraries, and those were cache-first forever (updates never arrived).
//
// Strategy:
//   install  — precache the app shell: all three modules, their vendor
//              libraries, the manifest and icons. An incomplete download
//              rejects installation, keeping the previous worker and shell.
//   module pages / navigations — network first (a new release reaches you the
//              next time you are online), cached copy when offline.
//   vendor, icons, manifest — stale-while-revalidate.
// Bump CACHE_VERSION only to force every client to re-download the shell.

const SCOPE_PATH = new URL(self.registration.scope).pathname;
const CACHE_VERSION = 'geosuite-app-v6:' + SCOPE_PATH;
const inScope = url => url.pathname.startsWith(SCOPE_PATH);
const shellURL = rel => new URL(rel, self.registration.scope).href;
const APP_SHELL = [
  './GeoSuite.html',
  './Core.html',
  './Assay.html',
  './Resource.html',
  './vendor/plotly.min.js',
  './vendor/jspdf.umd.min.js',
  './vendor/html2canvas.min.js',
  './vendor/jszip.min.js',
  './vendor/three.min.js',
  './manifest.webmanifest',
  './pwa/icon-192.png',
  './pwa/icon-512.png',
  './pwa/icon-maskable-512.png',
  './pwa/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Validate every download before opening/writing the next cache. A failed
    // vendor update must not activate a partial shell and retire the old one.
    const downloads = await Promise.all(APP_SHELL.map(async rel => {
      const url = shellURL(rel);
      const response = await fetch(url, { cache: 'reload' });
      if (!await cacheable(url, response)) throw new Error('Invalid app shell: ' + rel);
      return { url, response };
    }));
    const cache = await caches.open(CACHE_VERSION);
    await Promise.all(downloads.map(({ url, response }) => cache.put(url, response)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(n => n.startsWith('geosuite-app-') && (n.endsWith(':' + SCOPE_PATH) || (SCOPE_PATH === '/' && n === 'geosuite-app-v3')) && n !== CACHE_VERSION).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

function isModulePage(url) {
  return /\/(GeoSuite|Core|Assay|Resource)\.html$/.test(url.pathname);
}

function isStaticAsset(url) {
  const rel = url.pathname.slice(SCOPE_PATH.length);
  return rel.startsWith('vendor/') || rel.startsWith('pwa/') ||
         rel === 'manifest.webmanifest';
}

// Never replace a working offline app with a login redirect, error page or wrong asset.
async function cacheable(request, res) {
  if (!res || !res.ok || res.type==='opaque' || res.redirected) return false;
  const url=new URL(typeof request==='string'?request:request.url);
  if(res.url && new URL(res.url).origin!==url.origin)return false;
  const type=(res.headers.get('content-type')||'').toLowerCase();
  if(isModulePage(url)){
    // The unified shell carries the postMessage protocol, not an engine build id.
    if(url.pathname.endsWith('/GeoSuite.html'))
      return type.includes('text/html') && (await res.clone().text()).includes('orebit-shell-v1');
    return type.includes('text/html') && /window\.OREBIT_BUILD_ID=/.test((await res.clone().text()).slice(0,6000));
  }
  if(url.pathname.endsWith('.webmanifest')){
    if(type.includes('text/html'))return false;
    try{
      const man=JSON.parse(await res.clone().text());
      return Boolean(man&&typeof man==='object'&&typeof man.start_url==='string'&&Array.isArray(man.icons)&&man.icons.length>0);
    }catch(e){return false;}
  }
  if(url.pathname.endsWith('.js'))return /javascript/.test(type) && (await res.clone().text()).trim().length>0;
  if(url.pathname.endsWith('.png'))return type.includes('image/png') && (await res.clone().arrayBuffer()).byteLength>0;
  return !type.includes('text/html');
}
function unavailablePage(request) {
  // No user data is cleared. Static recovery still works if no app JS can load.
  const url=new URL(request.url);const phase=url.pathname.match(/(GeoSuite|Core|Assay|Resource)\.html$/)?.[1]||'GeoSuite';
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GeoSuite · reconnect</title><body style="font:16px system-ui;max-width:42rem;margin:10vh auto;padding:24px;line-height:1.6"><h1>GeoSuite is not available offline yet</h1><p>Connect to the internet and reopen ${phase} so its app files can be saved. Your project storage has not been cleared.</p><p lang="id">Sambungkan internet lalu buka kembali aplikasi agar file offline tersimpan. Penyimpanan proyek Anda tidak dihapus.</p><button onclick="location.reload()" style="padding:12px 24px;font:inherit">Retry / Coba lagi</button></body></html>`,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
async function networkFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  // Embed and installed-app query parameters select a launch mode, not a
  // different HTML build. Prefer the precache key over old query variants.
  const key = new URL(request.url);
  key.search = '';
  let hit = await cache.match(key.href) || await cache.match(request, {ignoreSearch:true});
  if(hit&&!await cacheable(request,hit))hit=null;
  const controller=new AbortController();
  const timer=hit?setTimeout(()=>controller.abort(),8000):null;
  try {
    // Revalidate the HTTP cache as well as our offline cache. A still-fresh
    // legacy 200 otherwise hides a new module/route until its cache expires.
    const res = await fetch(request,{signal:controller.signal,cache:'no-cache'});
    // fetch follows redirects before respondWith. Return a navigation redirect
    // so an old /try/ URL adopts the root scope instead of retaining that path.
    if (request.mode === 'navigate' && res.redirected && res.url &&
        new URL(res.url).origin === new URL(request.url).origin)
      return Response.redirect(res.url, 307);
    if (await cacheable(request,res)) await cache.put(key.href, res.clone());
    // Keep authentication/authorization responses visible. Only transient server failure uses cache.
    if((res.status>=500||res.status===408)&&hit)return hit;
    return res;
  } catch (e) {
    return hit || unavailablePage(request);
  } finally {if(timer)clearTimeout(timer);}
}
async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_VERSION);
  const hit = await cache.match(request, { ignoreSearch: true });
  const refresh = fetch(request)
    .then(async res => { if (await cacheable(request,res)) await cache.put(request, res.clone()); return res; })
    .catch(() => null);
  // Keep background revalidation alive even after the cached response is returned.
  event.waitUntil(refresh.then(()=>undefined));
  return hit || (await refresh) || Response.error();
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin || !inScope(url)) return;

  if (isModulePage(url)) {
    event.respondWith(networkFirst(request));
  } else if (isStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(request,event));
  }
  // Everything else (landing page, docs, images) goes to the network as usual.
});
