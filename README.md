# Discret

Conversation privée à deux, chiffrée de bout en bout, hébergeable sur Vercel.

## Comment ça marche
- Créer une conversation génère un identifiant et une clé AES-256 **dans le navigateur**.
- Le lien ressemble à `https://site/#s=…&k=…`. Ce qui suit `#` n'est jamais envoyé au serveur.
- Chaque message est chiffré (AES-GCM) avant l'envoi. Le serveur (MongoDB) ne garde que du texte illisible.
- Les messages restent disponibles même si l'autre personne n'est pas connectée.
- Sur Render (serveur Node + WebSocket) : messages instantanés. Sur Vercel : relevé toutes les 3 s, arrêté quand l'onglet est caché.
- Seuls les 2 premiers appareils qui ouvrent le lien peuvent entrer.
- Tout est effacé automatiquement après 7 jours sans nouveau message (variable `DUREE_JOURS`), ou tout de suite avec « Supprimer ».

## Structure
- `src/` : application React (chiffrement dans `src/crypto.js`)
- `api/salon.js` : fonction Vercel (POST /api/salon)
- `lib/` : logique de l'API et stockage MongoDB
- `server/index.js` : serveur Node (Render et tests en local), avec WebSocket pour le temps réel
- `render.yaml` : configuration Render (Blueprint)

## Tester en local
```bash
npm install
npm run build
npm start
```
Ouvrir http://localhost:3000. Sans `MONGODB_URI`, les messages sont gardés en mémoire (perdus à l'arrêt).

## Mettre en ligne sur Render (temps réel)
1. Render → New → Blueprint → choisir le dépôt GitHub `discret` (le fichier `render.yaml` est lu tout seul).
2. Renseigner `MONGODB_URI` (chaîne de connexion MongoDB Atlas) quand Render la demande → Apply.
3. Atlas → Network Access doit autoriser `0.0.0.0/0`.
En gratuit, le service se met en veille après 15 min sans visite : la première ouverture prend alors environ 1 minute.

## Mettre en ligne sur Vercel
1. **MongoDB Atlas** (gratuit) : créer un cluster M0, un utilisateur de base de données, autoriser l'accès réseau `0.0.0.0/0` (Vercel n'a pas d'IP fixe), copier la chaîne de connexion `mongodb+srv://…`.
2. **GitHub** : pousser ce dossier dans un dépôt.
3. **Vercel** : Add New → Project → importer le dépôt → Environment Variables : `MONGODB_URI` = la chaîne de connexion → Deploy.

## Limites
- Le lien **est** la clé : quiconque l'obtient avant l'autre personne peut lire. Envoyez-le par un canal sûr.
- Il faut faire confiance à l'hébergeur du site (il pourrait modifier le code envoyé au navigateur).
- Vercel et MongoDB voient les IP et les heures, pas le contenu.
- Sur Vercel, les messages arrivent avec environ 3 secondes de décalage (pas de connexion permanente).
- Code non audité. Pour des échanges vraiment sensibles, utilisez Signal.
