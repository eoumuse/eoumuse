import assert from 'node:assert/strict';
import test from 'node:test';
import { createGardenServer } from '../server.mjs';

test('portable garden serves all app entry points and their local assets', async t => {
  const server = createGardenServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/health').then(r => r.json())).app, 'otononiwa');
  const apps = await fetch(base + '/api/apps').then(r => r.json());
  assert.equal(apps.length, 7);
  assert.equal(apps.find(app => app.id === 'loopna')?.url, '/apps/loopna/');
  for (const app of apps) {
    const launched = await fetch(base + '/api/apps/' + app.id + '/start', { method: 'POST' }).then(r => r.json());
    assert.equal(launched.url, app.url);
    const page = await fetch(base + app.url);
    assert.equal(page.status, 200, app.id);
    const html = await page.text();
    // Inline JS in the standalone bundle can contain strings that look like URLs.
    const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script\s*>/gi, '$1</script>');
    for (const match of markup.matchAll(/(?:src|href)="([^"#]+)"/g)) {
      if (/^(https?:|data:)/.test(match[1])) continue;
      const asset = await fetch(new URL(match[1], base + app.url));
      assert.equal(asset.status, 200, app.id + ': ' + match[1]);
    }
  }
  const worklet = await fetch(base + '/apps/bio-me/record-worklet.js');
  assert.equal(worklet.status, 200);
  assert.match(worklet.headers.get('content-type'), /javascript/);
  // Samples are loaded dynamically by the sampler, outside the HTML asset walk.
  for (const name of ['shore-flow.mp3', 'shore-waves.mp3']) {
    const sample = await fetch(base + '/apps/bio-me/samples/' + name);
    assert.equal(sample.status, 200, name);
    assert.match(sample.headers.get('content-type'), /audio\/mpeg/);
    assert.ok((await sample.arrayBuffer()).byteLength > 1000, name);
  }
  const loopna = await fetch(base + '/apps/loopna/').then(r => r.text());
  assert.match(loopna, /サイン波 · まるいアルペジオ/);
  assert.match(loopna, /離すとループ/);
  const storage = await fetch(base + '/apps/loopna/platform.js').then(r => r.text());
  assert.match(storage, /otononiwa\.loopna\.release-to-loop\.state\.v1/);
  assert.doesNotMatch(storage, /messageHandlers|loopnaSavedState/);
  assert.equal((await fetch(base + '/api/apps/unknown/start', { method: 'POST' })).status, 404);
  assert.equal((await fetch(base + '/api/apps/isoloop/start', { method: 'POST', headers: { origin: 'https://other.example' } })).status, 403);
  for (const url of ['/.env', '/server.mjs', '/apps/isoloop/%2e%2e%5cpackage.json', '/apps/isoloop/%00']) {
    assert.equal((await fetch(base + url)).status, 404, url);
  }
});
