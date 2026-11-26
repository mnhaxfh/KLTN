import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL, fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.STAFF_PROFILE_TEST_URL || 'http://127.0.0.1:5187';
const moduleUrl = '/@fs/' + fileURLToPath(new URL('../../../packages/api-client/src/sessionCache.ts', import.meta.url)).replaceAll('\\', '/');

async function fixture(run) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const context = await browser.newContext();
    await context.route('**/__idb_test__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>IndexedDB isolation</title>' }));
    const a = await context.newPage(), b = await context.newPage();
    for (const page of [a, b]) {
      await page.goto(base + '/__idb_test__');
      await page.evaluate(async path => {
        window.cacheModule = await import(path);
        window.cache = new window.cacheModule.DisplayProfileCache();
        window.identity = JSON.stringify(['sid-a', 'user-a', 'doctor']);
        window.profile = (version, name) => ({ identity, version: `2030-01-01T00:00:00.00000${version}+00:00`, name });
      }, moduleUrl);
    }
    await a.evaluate(() => cache.publish(profile(1, 'Original'), () => true));
    await run(a, b);
  } finally { await browser.close(); }
}

test('Native IndexedDB serializes a newer writer already holding the readwrite transaction', { timeout: 30000 }, () => fixture(async (a, b) => {
  await a.evaluate(() => {
    const request = indexedDB.open(cacheModule.PROFILE_DB, 1);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(cacheModule.PROFILE_STORE, 'readwrite');
      const store = tx.objectStore(cacheModule.PROFILE_STORE);
      const hold = () => {
        store.get('active').onsuccess = () => {
          window.held = true;
          if (!window.release) hold();
          else store.put(profile(3, 'Newer tab'), 'active');
        };
      };
      hold();
      tx.oncomplete = () => db.close();
    };
  });
  await a.waitForFunction(() => window.held);
  await b.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      window.queued = true;
      return original.apply(this, args);
    };
    window.pending = cache.publish(profile(2, 'Late tab'), () => true).then(value => {
      window.finished = true;
      return value;
    });
  });
  await b.waitForFunction(() => window.queued);
  assert.equal(await b.evaluate(() => Boolean(window.finished)), false);
  await a.evaluate(() => { window.release = true; });
  assert.deepEqual(await b.evaluate(async () => {
    const result = await pending;
    return { changed: result.changed, name: result.profile.name };
  }), { changed: false, name: 'Newer tab' });
}));

test('Native abort leaves the earlier committed display record readable', { timeout: 30000 }, () => fixture(async a => {
  const state = await a.evaluate(async () => {
    const original = IDBObjectStore.prototype.put;
    let injected = false, rejected = false;
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args);
      if (this.name === cacheModule.PROFILE_STORE) {
        injected = true;
        this.transaction.abort();
      }
      return request;
    };
    try { await cache.publish(profile(2, 'Must roll back'), () => true); }
    catch { rejected = true; }
    finally { IDBObjectStore.prototype.put = original; }
    return { injected, rejected, name: (await cache.read(identity)).name };
  });
  assert.deepEqual(state, { injected: true, rejected: true, name: 'Original' });
}));

test('A blocked database open rejects within the configured timeout', { timeout: 30000 }, () => fixture(async a => {
  const outcome = await a.evaluate(async () => {
    const stuckFactory = { open: () => ({}) };
    try { await new cacheModule.IndexedDbProfileDriver(stuckFactory, 100).transact(() => 1); }
    catch (error) { return error.message; }
  });
  assert.equal(outcome, 'indexeddb_timeout');
}));
