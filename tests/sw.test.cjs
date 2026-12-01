const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

function createWorker(scope = 'https://example.test/pointage-pro/') {
  const handlers = new Map();
  const stores = new Map();
  const requested = [];
  let failDownloads = false;
  let claims = 0;
  let forcedActivations = 0;
  const caches = {
    async open(name) {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          entries,
          async addAll(requests) {
            requested.push(...requests);
            if (failDownloads) throw new Error('Network unavailable');
            for (const request of requests) entries.set(request.url, new Response(request.url));
          },
          async match(url) { return entries.get(typeof url === 'string' ? url : url.url)?.clone(); }
        });
      }
      return stores.get(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const context = {
    URL, Request, Response, caches,
    fetch: async request => new Response(`network:${request.url}`),
    self: {
      registration: { scope },
      location: new URL('sw.js', scope),
      clients: { async claim() { claims += 1; } },
      skipWaiting() { forcedActivations += 1; },
      addEventListener(type, handler) { handlers.set(type, handler); }
    }
  };
  vm.runInNewContext(source, context, { filename: 'sw.js' });
  async function lifecycle(type) {
    let pending;
    handlers.get(type)({ waitUntil(value) { pending = value; } });
    await pending;
  }
  async function message(type) {
    let pending;
    let result;
    handlers.get('message')({
      data: { type },
      ports: [{ postMessage(value) { result = value; } }],
      waitUntil(value) { pending = value; }
    });
    await pending;
    return result;
  }
  async function request(url, mode = 'navigate', method = 'GET') {
    let pending;
    handlers.get('fetch')({
      request: { url, mode, method },
      respondWith(value) { pending = value; }
    });
    return pending;
  }
  return {
    stores, requested, lifecycle, message, request,
    setFailedDownloads(value) { failDownloads = value; },
    get claims() { return claims; },
    get forcedActivations() { return forcedActivations; }
  };
}

test('prepares every app and export asset within a nested hosting scope', async () => {
  const worker = createWorker();
  assert.equal((await worker.message('POINTAGE_CACHE_STATUS')).ready, false);
  await worker.lifecycle('install');
  const paths = worker.requested.map(request => new URL(request.url).pathname);
  assert.ok(paths.includes('/pointage-pro/Index.html'));
  assert.ok(paths.includes('/pointage-pro/index.html'));
  assert.ok(paths.includes('/pointage-pro/vendor/html2canvas.min.js'));
  assert.ok(paths.includes('/pointage-pro/vendor/html2pdf.bundle.min.js'));
  assert.ok(paths.every(value => value.startsWith('/pointage-pro/')));
  assert.ok(worker.requested.every(request => request.cache === 'reload'));
  assert.equal((await worker.message('POINTAGE_CACHE_STATUS')).ready, true);
  assert.equal(worker.forcedActivations, 0);
});

test('a failed install rejects instead of claiming offline readiness', async () => {
  const worker = createWorker();
  worker.setFailedDownloads(true);
  await assert.rejects(worker.lifecycle('install'), /Network unavailable/);
  assert.equal((await worker.message('POINTAGE_CACHE_STATUS')).ready, false);
  assert.equal(worker.claims, 0);
});

test('missing cached exports are reported and can be repaired after reconnection', async () => {
  const worker = createWorker();
  await worker.lifecycle('install');
  const cache = [...worker.stores.values()][0];
  cache.entries.delete('https://example.test/pointage-pro/vendor/html2pdf.bundle.min.js');
  assert.equal((await worker.message('POINTAGE_CACHE_STATUS')).ready, false);
  worker.setFailedDownloads(true);
  assert.equal((await worker.message('POINTAGE_PREPARE_OFFLINE')).ready, false);
  worker.setFailedDownloads(false);
  assert.equal((await worker.message('POINTAGE_PREPARE_OFFLINE')).ready, true);
});

test('activation only deletes obsolete caches belonging to this scope', async () => {
  const worker = createWorker();
  await worker.lifecycle('install');
  const current = [...worker.stores.keys()][0];
  const old = current.replace(/[^:]+$/, '0.9.0');
  const otherScope = current.replace('pointage-pro%2F', 'another-app%2F');
  worker.stores.set(old, {});
  worker.stores.set(otherScope, {});
  worker.stores.set('unrelated-app-cache', {});
  await worker.lifecycle('activate');
  assert.equal(worker.stores.has(current), true);
  assert.equal(worker.stores.has(old), false);
  assert.equal(worker.stores.has(otherScope), true);
  assert.equal(worker.stores.has('unrelated-app-cache'), true);
  assert.equal(worker.claims, 1);
  assert.equal(worker.forcedActivations, 0);
});

test('offline app navigation preserves uppercase entry and query variants', async () => {
  const worker = createWorker();
  await worker.lifecycle('install');
  for (const url of [
    'https://example.test/pointage-pro/',
    'https://example.test/pointage-pro/index.html',
    'https://example.test/pointage-pro/Index.html?demo=1'
  ]) {
    const response = await worker.request(url);
    assert.equal(await response.text(), 'https://example.test/pointage-pro/Index.html');
  }
  const library = await worker.request('https://example.test/pointage-pro/vendor/html2canvas.min.js?v=1', 'cors');
  assert.equal(await library.text(), 'https://example.test/pointage-pro/vendor/html2canvas.min.js');
  assert.equal(await worker.request('https://example.test/pointage-pro/docs/guide.html'), undefined);
  assert.equal(await worker.request('https://other.test/pointage-pro/Index.html'), undefined);
  assert.equal(await worker.request('https://example.test/pointage-pro/Index.html', 'navigate', 'POST'), undefined);
});
