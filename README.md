# IPTV-app

Lecteur IPTV (playlist M3U / M3U8, HLS, TS) pour TV Hisense VIDAA — application web HTML5 pilotée à la télécommande.

## Utilisation
- Premier lancement : saisir l'URL de la playlist M3U (mémorisée ensuite).
- ↑ ↓ ← → naviguer · OK lire / plein écran · RETOUR afficher/masquer la liste
- En lecture : ↑ ↓ ou CH+ / CH- pour zapper, touches chiffres pour un numéro de chaîne
- Si un format ne marche pas, l'app essaie les autres toute seule (HLS, TS, lecteur natif, puis `.m3u8` / `.ts` chez les fournisseurs Xtream) et retient celui qui marche
- ROUGE playlist · VERT recherche · JAUNE favori

## Installation sur la TV (app dans le menu)
Les apps VIDAA sont des web apps hébergées. Il faut donc servir ce dossier en HTTP(S) puis l'enregistrer sur la TV :

1. Héberger le dossier (nginx/Apache sur le réseau local, ou GitHub Pages). Préférer **HTTP local** si vos flux sont en `http://` (une page HTTPS bloque les flux HTTP).
2. TV : ouvrir l'app **Navigateur** → `hisense://debug`
3. Remplir :
   - App Name : `IPTV`
   - Thumbnail : `http://<serveur>/thumbnail.png`
   - IconSmall : `http://<serveur>/icon-256.png`
   - IconLarge : `http://<serveur>/icon-512.png`
   - App Url : `http://<serveur>/`
   - Resolution : `1080`
4. Install.

Sur les firmwares récents (VIDAA OS 9+) cette installation peut être bloquée par Hisense ; dans ce cas, ouvrir l'URL dans le Navigateur de la TV et l'ajouter aux favoris.

## Playlist protégée par CORS
Si le serveur de la playlist refuse l'accès depuis un navigateur, renseigner un proxy CORS dans l'écran « Playlist ».

## Serveur local pour la TV (recommandé)
`server.js` sert l'app en HTTP et ajoute un proxy de flux : plus de blocage CORS ni http/https. L'app détecte le proxy automatiquement.
**Ne pas exposer ce serveur sur Internet** (proxy ouvert) — réseau local uniquement.

Node.js 18 ou plus récent, aucune dépendance à installer : `npm run serve` pour lancer, `npm test` pour les tests.

### Docker
```
docker build -t iptv-app .
docker run -d --restart unless-stopped -p 8787:8787 --name iptv-app iptv-app
```

### LXC / Debian sans Docker
```
apt install -y nodejs git
git clone https://github.com/Nial-Techcom/IPTV-app /opt/iptv-app
cat > /etc/systemd/system/iptv-app.service <<'EOF'
[Unit]
Description=IPTV app
After=network.target
[Service]
WorkingDirectory=/opt/iptv-app
ExecStart=/usr/bin/node server.js
Restart=always
[Install]
WantedBy=multi-user.target
EOF
systemctl enable --now iptv-app
```

### Enregistrer sur la TV (`hisense://debug`)
Remplacer `<ip>` par l'IP du serveur :
- App Name : `IPTV`
- Thumbnail : `http://<ip>:8787/thumbnail.png`
- IconSmall : `http://<ip>:8787/icon-256.png`
- IconLarge : `http://<ip>:8787/icon-512.png`
- App Url : `http://<ip>:8787/`
- Resolution : `1080`
