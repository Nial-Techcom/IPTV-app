# IPTV-app

Lecteur IPTV (playlist M3U / M3U8, HLS, TS) pour TV Hisense VIDAA — application web HTML5 pilotée à la télécommande.

## Utilisation
- Premier lancement : saisir l'URL de la playlist M3U (mémorisée ensuite).
- ↑ ↓ ← → naviguer · OK lire / plein écran · RETOUR afficher/masquer la liste
- En lecture : ↑ ↓ ou CH+ / CH- pour zapper, touches chiffres pour un numéro de chaîne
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
