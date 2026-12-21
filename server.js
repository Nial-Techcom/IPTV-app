// Serveur local pour la TV VIDAA : sert l'app en HTTP + proxy de flux (sans CORS, sans blocage http/https).
// Usage : node server.js   (port 8787 par defaut, variable PORT)
// A garder sur le reseau local : ne pas exposer sur Internet (proxy ouvert).
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8787;
const UA = 'VLC/3.0.20 LibVLC/3.0.20';
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/icon-256.png': ['icon-256.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/thumbnail.png': ['thumbnail.png', 'image/png']
};

function upstream(target, req, redirects, cb) {
  let done = false;
  const finish = (e, r, u) => { if (!done) { done = true; cb(e, r, u); } };
  let url;
  try { url = new URL(target); } catch (e) { return finish(new Error('URL invalide')); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return finish(new Error('Protocole non supporte'));
  const headers = { 'User-Agent': UA, Accept: '*/*' };
  if (req.headers.range) headers.Range = req.headers.range;
  const lib = url.protocol === 'https:' ? https : http;
  const r = lib.request(url, { method: 'GET', headers, timeout: 20000 }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
      res.resume();
      done = true;
      return upstream(new URL(res.headers.location, url).href, req, redirects + 1, cb);
    }
    finish(null, res, url.href);
  });
  r.on('timeout', () => r.destroy(new Error('Delai depasse')));
  r.on('error', (e) => finish(e));
  r.end();
}

const cache = new Map();
let active = 0;
const waiting = [];
function probe(target, cb) {
  let done = false;
  const fin = (v) => { if (!done) { done = true; clearTimeout(t); cb(v); } };
  const t = setTimeout(() => fin({ s: 'unk', c: 0 }), 8000);
  upstream(target, { headers: {} }, 0, (err, res) => {
    if (done) { if (res) res.destroy(); return; }
    if (err) {
      const code = String(err.code || err.message);
      return fin({ s: /ENOTFOUND|ECONNREFUSED/.test(code) ? 'down' : 'unk', c: 0, e: code });
    }
    const c = res.statusCode;
    res.destroy();
    if (c >= 200 && c < 300) fin({ s: 'up', c });
    else if (c === 429 || (c >= 300 && c < 400)) fin({ s: 'unk', c });
    else fin({ s: 'down', c });
  });
}
function check(target, cb) {
  const c = cache.get(target);
  if (c && Date.now() - c.t < 300000) return cb(c.v);
  const run = () => {
    active++;
    probe(target, (v) => {
      cache.set(target, { t: Date.now(), v });
      active--;
      cb(v);
      const n = waiting.shift();
      if (n) n();
    });
  };
  if (active < 6) run(); else waiting.push(run);
}

function rewrite(body, base) {
  const P = (u) => {
    try { return '/proxy?url=' + encodeURIComponent(new URL(u, base).href); } catch (e) { return u; }
  };
  return body.split(/\r?\n/).map((l) => {
    if (!l.trim()) return l;
    if (l[0] === '#') return l.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + P(u) + '"');
    return P(l.trim());
  }).join('\n');
}

function proxy(req, res, target) {
  upstream(target, req, 0, (err, up, finalUrl) => {
    if (err) {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Erreur proxy : ' + err.message);
    }
    const h = { 'Access-Control-Allow-Origin': '*' };
    ['content-type', 'content-range', 'accept-ranges'].forEach((k) => { if (up.headers[k]) h[k] = up.headers[k]; });
    const ct = (up.headers['content-type'] || '').toLowerCase();
    const maybeM3U = /mpegurl/.test(ct) || /\.m3u8?(\?|$)/i.test(finalUrl);
    if (maybeM3U) {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => {
        let body = Buffer.concat(chunks).toString('utf8');
        // Manifeste HLS : on fait passer segments et sous-playlists par le proxy.
        // Playlist de chaines (sans #EXT-X-) : renvoyee telle quelle.
        if (body.indexOf('#EXT-X-') >= 0) body = rewrite(body, finalUrl);
        h['content-type'] = h['content-type'] || 'application/vnd.apple.mpegurl';
        h['content-length'] = Buffer.byteLength(body);
        res.writeHead(up.statusCode, h);
        res.end(body);
      });
      up.on('error', () => res.end());
      return;
    }
    if (up.headers['content-length']) h['content-length'] = up.headers['content-length'];
    res.writeHead(up.statusCode, h);
    up.pipe(res);
    up.on('error', () => res.end());
    res.on('close', () => up.destroy());
  });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/__proxy_ok') { res.writeHead(200); return res.end('ok'); }
  if (u.pathname === '/check') {
    const t = u.searchParams.get('url');
    if (!t) { res.writeHead(400); return res.end('url manquante'); }
    return check(t, (v) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); });
  }
  if (u.pathname === '/proxy') {
    const t = u.searchParams.get('url');
    if (!t) { res.writeHead(400); return res.end('url manquante'); }
    return proxy(req, res, t);
  }
  const f = FILES[u.pathname];
  if (!f) { res.writeHead(404); return res.end('Introuvable'); }
  fs.readFile(path.join(__dirname, f[0]), (e, d) => {
    if (e) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-cache' });
    res.end(d);
  });
}).listen(PORT, '0.0.0.0', () => console.log('IPTV : http://<ip-de-ce-serveur>:' + PORT + '/'));
