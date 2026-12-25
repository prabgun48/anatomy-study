// Lets the site open without a connection. When there is one, every file still comes from the
// network first, so a change you publish appears the next time the page is opened.
// Study progress is not stored here. To switch this off for good, replace the whole file with:
//   self.registration.unregister();

const CACHE = 'anatomy-study-files';
const PATIENCE = 3000; // ms to wait on a slow connection before opening the saved copy
const OURS = 'name="application-name" content="Anatomy study"'; // marks our own pages
const savedLoads = new Set(); // page loads that were answered from the saved copy

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(e.request.mode === 'navigate' ? openPage(e) : getFile(e));
});

/** One name for each file: no ?query, and index.html is the folder itself. */
const nameOf = (url) => url.split(/[?#]/)[0].replace(/\/index\.html$/, '/');
const find = async (url) => (await caches.open(CACHE)).match(nameOf(url));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openPage(e) {
  const saved = await find(e.request.url);
  const fresh = download(e, true);
  if (!saved) return fresh;
  const page = await Promise.race([fresh.catch(() => null), wait(PATIENCE)]);
  if (page) return page;
  savedLoads.add(e.resultingClientId);
  return saved;
}

async function getFile(e) {
  const saved = await find(e.request.url);
  if (saved && savedLoads.has(e.clientId)) return saved; // do not mix saved and new files in one page
  return download(e, false).catch((failed) => { if (saved) return saved; throw failed; });
}

/** Fetch from the network and keep a copy. */
async function download(e, isPage) {
  const { url } = e.request;
  const res = await fetch(url, { cache: 'no-cache', redirect: isPage ? 'manual' : 'follow' });
  if (!res.ok || res.redirected) return res; // missing files, redirects and sign-in pages are passed on, never kept
  // GitHub lets browsers reuse files for ten minutes without asking. That would hide an update, so say otherwise.
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'no-cache');
  const body = await res.arrayBuffer(); // complete before it is stored, so a stalled download cannot block the copy
  const again = () => new Response(body, { status: res.status, statusText: res.statusText, headers });
  e.waitUntil(keep(url, again(), isPage).catch(() => {})); // a full disk must not stop the page
  return again();
}

async function keep(url, res, isPage) {
  // A Wi-Fi sign-in or blocked-site page can arrive in place of ours. Never save one.
  const html = (res.headers.get('content-type') ?? '').includes('text/html');
  if (html !== isPage || (isPage && !(await res.clone().text()).includes(OURS))) return;
  const saved = await find(url);
  if (saved?.headers.get('etag') && saved.headers.get('etag') === res.headers.get('etag')) return;
  await (await caches.open(CACHE)).put(nameOf(url), res);
}
