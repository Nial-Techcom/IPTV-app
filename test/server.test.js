const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const net = require('net');
const zlib = require('zlib');
const server = require('../server.js');

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + s.address().port)));
const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); return f(); };
const HLS = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXTINF:4,\nseg.ts\n';
const LIST = '#EXTM3U\n#EXTINF:-1,A\nhttp://x/a.ts\n';

let app, up, slow = 0, live = 0;
const origin = http.createServer((req, res) => {
  const p = req.url;
  if (p === '/hls') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(HLS); }
  if (p === '/list.m3u') return res.end(LIST);
  if (p === '/gz.m3u') {
    const gz = /gzip/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, gz ? { 'Content-Encoding': 'gzip' } : {});
    return res.end(gz ? zlib.gzipSync(LIST) : LIST);
  }
  if (p === '/redir') { res.writeHead(302, { Location: '/hls' }); return res.end(); }
  if (p === '/badredir') { res.writeHead(302, { Location: 'http://[' }); return res.end(); }
  if (p === '/range') { res.writeHead(206, { 'Content-Range': 'bytes 0-3/9' }); return res.end(req.headers.range); }
  if (p === '/empty') { res.writeHead(404); return res.end(); }
  if (p === '/cut') { res.writeHead(200, { 'Content-Length': 1000 }); res.write('G'.repeat(200)); return setTimeout(() => res.destroy(), 50); }
  if (p === '/slow') { slow++; req.on('close', () => slow--); return; }
  if (p === '/live') { live++; res.write(Buffer.alloc(376, 0x47)); const t = setInterval(() => res.write(Buffer.alloc(188, 0x47)), 20); res.on('close', () => { clearInterval(t); live--; }); return; }
  res.writeHead(404); res.end('non');
});
const px = (p) => app + '/proxy?url=' + encodeURIComponent(up + p);

test.before(async () => { app = await listen(server); up = await listen(origin); });
test.after(() => { [server, origin].forEach((s) => { s.close(); s.closeAllConnections(); }); });

test('manifeste HLS sans extension ni bon type : reecrit, redirection comprise', async () => {
  for (const p of ['/hls', '/redir']) {
    const r = await fetch(px(p)), t = await r.text();
    assert.match(r.headers.get('content-type'), /mpegurl/);
    assert.ok(t.includes('/proxy?url=' + encodeURIComponent(up + '/seg.ts')));
    assert.ok(t.includes('URI="/proxy?url=' + encodeURIComponent(up + '/k.bin')));
  }
});
test('playlist de chaines renvoyee telle quelle', async () => {
  assert.equal(await (await fetch(px('/list.m3u'))).text(), LIST);
});
test('playlist (list=1) : transmise compressee', async () => {
  const r = await fetch(app + '/proxy?list=1&url=' + encodeURIComponent(up + '/gz.m3u'));
  assert.equal(r.headers.get('content-encoding'), 'gzip');
  assert.equal(await r.text(), LIST);
  assert.equal((await fetch(px('/gz.m3u'))).headers.get('content-encoding'), null);
});
test('Range et reponse vide', async () => {
  const r = await fetch(px('/range'), { headers: { Range: 'bytes=0-3' } });
  assert.equal(r.status, 206);
  assert.equal(await r.text(), 'bytes=0-3');
  assert.equal((await fetch(px('/empty'))).status, 404);
});
test('requete ou redirection invalide : le serveur ne tombe pas', async () => {
  await new Promise((ok) => {
    const s = net.connect(new URL(app).port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
    s.resume(); s.on('close', ok);
  });
  assert.equal((await fetch(px('/badredir'))).status, 502);
  assert.equal((await fetch(app + '/proxy?url=ftp://x/')).status, 502);
  assert.equal(await (await fetch(app + '/__proxy_ok')).text(), 'ok');
});
test('flux coupe : erreur cote client au lieu d\'une attente infinie', async () => {
  await assert.rejects(fetch(px('/cut')).then((r) => r.arrayBuffer()));
});
test('client parti : connexion fournisseur liberee', async () => {
  for (const [p, n] of [['/slow', () => slow], ['/live', () => live]]) {
    const ac = new AbortController();
    const f = fetch(px(p), { signal: ac.signal }).catch(() => {});
    assert.ok(await until(() => n() === 1));
    ac.abort(); await f;
    assert.ok(await until(() => n() === 0), p);
  }
});
test('/check', async () => {
  const c = async (p) => (await fetch(app + '/check?url=' + encodeURIComponent(up + p))).json();
  assert.equal((await c('/list.m3u')).s, 'up');
  assert.equal((await c('/rien')).s, 'down');
});
