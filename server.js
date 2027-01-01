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

// Renvoie une fonction qui abandonne la requete (client parti, delai depasse).
function upstream(target, req, cb) {
  let done = false, aborted = false, current = null;
  const finish = (e, r, u) => { if (!done) { done = true; cb(e, r, u); } };
  const go = (href, redirects) => {
    if (aborted) return;
    try {
      const url = new URL(href);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return finish(new Error('Protocole non supporte'));
      const headers = { 'User-Agent': UA, Accept: '*/*', 'Accept-Encoding': req.encoding || 'identity' };
      if (req.headers.range) headers.Range = req.headers.range;
      const lib = url.protocol === 'https:' ? https : http;
      const r = current = lib.request(url, { method: 'GET', headers, timeout: 20000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
          res.on('error', () => {});
          res.resume();
          let next;
          try { next = new URL(res.headers.location, url).href; } catch (e) { return finish(new Error('Redirection invalide')); }
          return go(next, redirects + 1);
        }
        finish(null, res, url.href);
      });
      r.on('timeout', () => r.destroy(new Error('Delai depasse')));
      r.on('error', (e) => { if (r === current) finish(e); });
      r.end();
    } catch (e) { finish(new Error('URL invalide')); }
  };
  go(target, 0);
  return () => { aborted = true; done = true; if (current) current.destroy(); };
}

const cache = new Map();
let active = 0;
const waiting = [];
function probe(target, cb) {
  let done = false;
  const fin = (v) => { if (!done) { done = true; clearTimeout(t); cb(v); } };
  let abort = () => {};
  const t = setTimeout(() => { abort(); fin({ s: 'unk', c: 0 }); }, 8000);
  abort = upstream(target, { headers: {} }, (err, res) => {
    if (err) {
      const code = String(err.code || err.message);
      return fin({ s: /ENOTFOUND|ECONNREFUSED/.test(code) ? 'down' : 'unk', c: 0, e: code });
    }
    const c = res.statusCode;
    res.on('error', () => {});
    res.destroy();
    if (c >= 200 && c < 300) fin({ s: 'up', c });
    else if (c === 429 || (c >= 300 && c < 400)) fin({ s: 'unk', c });
    else fin({ s: 'down', c });
  });
}
function check(target, cb) {
  const c = cache.get(target);
  if (c && Date.now() - c.t < 240000) return cb(c.v);
  const run = () => {
    active++;
    probe(target, (v) => {
      cache.delete(target);
      cache.set(target, { t: Date.now(), v });
      if (cache.size > 5000) cache.delete(cache.keys().next().value);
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
    if (/^data:/i.test(u)) return u;
    try { return '/proxy?url=' + encodeURIComponent(new URL(u, base).href); } catch (e) { return u; }
  };
  return body.split(/\r?\n/).map((l) => {
    if (!l.trim()) return l;
    if (l[0] === '#') return l.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + P(u) + '"');
    return P(l.trim());
  }).join('\n');
}

// Playlist de chaines : renvoyee telle quelle. Manifeste HLS : tout passe par le proxy.
const isHls = (body) => /^#EXT-X-(TARGETDURATION|STREAM-INF)/m.test(body);

// list : playlist de chaines, souvent lourde. On la demande compressee (le navigateur
// decompresse) et on la transmet au fur et a mesure, sans la reecrire.
function proxy(req, res, target, list) {
  const from = list ? { headers: {}, encoding: req.headers['accept-encoding'] } : req;
  const abort = upstream(target, from, (err, up, finalUrl) => {
    if (err) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Erreur proxy : ' + err.message);
    }
    const h = { 'Access-Control-Allow-Origin': '*' };
    ['content-type', 'content-range', 'accept-ranges', 'content-encoding'].forEach((k) => { if (up.headers[k]) h[k] = up.headers[k]; });
    // Flux coupe en route : on coupe aussi le client pour que le lecteur le voie.
    up.on('error', () => res.destroy());
    const stream = (first) => {
      if (up.headers['content-length']) h['content-length'] = up.headers['content-length'];
      res.writeHead(up.statusCode, h);
      if (first) res.write(first);
      up.pipe(res);
    };
    if (list) return stream();
    const manifest = (first) => {
      const chunks = [first];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => {
        let body = Buffer.concat(chunks);
        const text = body.toString('utf8');
        if (isHls(text)) {
          body = Buffer.from(rewrite(text, finalUrl));
          h['content-type'] = 'application/vnd.apple.mpegurl';
        }
        h['content-type'] = h['content-type'] || 'application/vnd.apple.mpegurl';
        h['content-length'] = body.length;
        res.writeHead(up.statusCode, h);
        res.end(body);
      });
    };
    // Beaucoup de serveurs envoient un manifeste sans extension .m3u8 ni bon
    // Content-Type : on se fie au debut du contenu.
    const MAGIC = '#EXTM3U';
    let head = Buffer.alloc(0);
    const onData = (c) => {
      head = Buffer.concat([head, c]);
      const t = head.toString('utf8').replace(/^\uFEFF/, '').trimStart();
      if (t.length < MAGIC.length && MAGIC.startsWith(t) && head.length < 64) return;
      up.pause();
      up.removeListener('data', onData);
      up.removeListener('end', onEnd);
      if (up.statusCode === 200 && t.startsWith(MAGIC)) manifest(head); else stream(head);
      up.resume();
    };
    const onEnd = () => { res.writeHead(up.statusCode, h); res.end(head); };
    up.on('data', onData);
    up.on('end', onEnd);
  });
  // Changement de chaine : liberer tout de suite la connexion chez le fournisseur.
  res.on('close', abort);
}

const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); return res.end('Requete invalide'); }
  if (u.pathname === '/__proxy_ok') { res.writeHead(200); return res.end('ok'); }
  if (u.pathname === '/check') {
    const t = u.searchParams.get('url');
    if (!t) { res.writeHead(400); return res.end('url manquante'); }
    return check(t, (v) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); });
  }
  if (u.pathname === '/proxy') {
    const t = u.searchParams.get('url');
    if (!t) { res.writeHead(400); return res.end('url manquante'); }
    return proxy(req, res, t, u.searchParams.has('list'));
  }
  const f = FILES[u.pathname];
  if (!f) { res.writeHead(404); return res.end('Introuvable'); }
  fs.readFile(path.join(__dirname, f[0]), (e, d) => {
    if (e) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log('IPTV : http://<ip-de-ce-serveur>:' + PORT + '/'));
}
module.exports = server;
