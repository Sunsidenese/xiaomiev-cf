import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { signSession } from '../src/crypto.js';

const base = 'https://dashboard.example';
const settings = { map_enabled: '1', map_provider: 'amap' };
const env = {
  AUTH_SECRET: 'session-test-only',
  AMAP_KEY: 'example-web-key',
  AMAP_SECURITY_CODE: 'example-security-code',
  DB: { prepare(sql) { return { first: async () => ({ value: settings[sql.match(/key='(\w+)'/)[1]] }) }; } },
};
const cookie = 'evv_session=' + await signSession(env.AUTH_SECRET);
const run = (path, config = env, init = {}) => worker.fetch(new Request(base + path, {
  headers: { cookie }, ...init,
}), config, {});
const route = '/_AMapService/v4/map/styles';
test('both config and map service require a session', async () => {
  for (const path of ['/api/config', route]) assert.equal((await run(path, env, { headers: {} })).status, 401);
});
test('send only the Web key when the official provider is active', async () => {
  const response = await run('/api/config');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const cfg = await response.json();
  assert.equal(cfg.amapKeyConfigured, true);
  assert.equal(cfg.amapKey, env.AMAP_KEY);
  assert.ok(!JSON.stringify(cfg).includes(env.AMAP_SECURITY_CODE));
  assert.ok(!Object.hasOwn(cfg, 'amapSecurityCode'));
  for (const [key, value] of [['map_enabled', '0'], ['map_provider', 'tiles']]) {
    const prev = settings[key];
    settings[key] = value;
    const hidden = await (await run('/api/config')).json();
    assert.equal(hidden.amapKey, '');
    settings[key] = prev;
  }
});
test('missing or duplicate configuration leaves tiles available', async () => {
  for (const part of [{ AMAP_KEY: '' }, { AMAP_SECURITY_CODE: ' ' }, { AMAP_KEY: env.AMAP_SECURITY_CODE }]) {
    const cfg = { ...env, ...part };
    const view = await (await run('/api/config', cfg)).json();
    assert.equal(view.amapKey, '');
    assert.equal(view.amapKeyConfigured, false);
    assert.equal((await run(route, cfg)).status, 503);
  }
});
test('map requests use fixed upstreams with the configured key pair only', async t => {
  let nextHost;
  const stub = t.mock.method(globalThis, 'fetch', async (target, init) => {
    const url = new URL(target);
    const headers = new Headers(init.headers);
    assert.equal(init.redirect, 'manual');
    assert.equal(headers.get('referer'), base + '/');
    assert.equal(headers.has('cookie'), false);
    assert.equal(headers.has('authorization'), false);
    assert.equal(url.origin, 'https://' + nextHost);
    assert.deepEqual(url.searchParams.getAll('key'), [env.AMAP_KEY]);
    assert.deepEqual(url.searchParams.getAll('jscode'), [env.AMAP_SECURITY_CODE]);
    assert.equal(url.searchParams.get('style'), 'normal');
    return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'not-forwarded' } });
  });
  for (const [suffix, host] of [['v4/map/styles', 'webapi.amap.com'], ['v3/log/init', 'restapi.amap.com'], ['v3/vectormap', 'fmap01.amap.com']]) {
    nextHost = host;
    const r = await run('/_AMapService/' + suffix + '?style=normal&key=ignored&jscode=ignored');
    assert.equal(r.status, 200);
    assert.equal(r.headers.has('set-cookie'), false);
    assert.deepEqual(await r.json(), { ok: true });
  }
  assert.equal(stub.mock.callCount(), 3);
});
test('reject non-map requests, cross-site requests and redirects', async t => {
  const stub = t.mock.method(globalThis, 'fetch', async () => Response.redirect(base));
  assert.equal((await run(route, env, { method: 'POST' })).status, 405);
  assert.equal((await run(route, env, { headers: { cookie, 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await run('/_AMapService/invalid')).status, 404);
  assert.equal(stub.mock.callCount(), 0);
  assert.equal((await run(route)).status, 502);
  assert.equal(stub.mock.callCount(), 1);
});
test('suppress upstream diagnostics containing the security code', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(String(url)));
  const r = await run(route);
  assert.equal(r.status, 502);
  assert.equal(await r.text(), '');
});

test('configure the same-origin proxy before loading the JS SDK with the Web key', async t => {
  const { createMap } = await import('../public/map.js');
  const cfg = await (await run('/api/config')).json();
  const elem = () => ({ dataset: {}, setAttribute() {}, addEventListener() {}, append() {}, appendChild() {} });
  let seen;
  globalThis.location = { origin: base };
  globalThis.window = {};
  globalThis.document = {
    documentElement: elem(),
    createElement: elem,
    addEventListener() {},
    head: { appendChild(s) {
      seen = { config: window._AMapSecurityConfig, url: s.src, ref: s.referrerPolicy };
      window.AMap = { Map: class {} };
      s.onload();
    } },
  };
  t.after(() => { delete globalThis.document; delete globalThis.window; delete globalThis.location; });
  const map = await createMap(elem(), cfg);
  assert.equal(map.engine, '高德地图 JS API');
  assert.deepEqual(seen.config, { serviceHost: base + '/_AMapService' });
  assert.equal(seen.ref, 'origin');
  assert.equal(new URL(seen.url).searchParams.get('key'), env.AMAP_KEY);
  assert.ok(!JSON.stringify(seen).includes(env.AMAP_SECURITY_CODE));
});
