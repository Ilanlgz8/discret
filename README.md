# Discret

Salon de discussion privé et éphémère pour 2 personnes, chiffré de bout en bout.

## Comment ça marche
- Créer un salon génère un identifiant et une clé AES-256 **dans le navigateur**.
- Le lien partagé ressemble à `https://site/#s=…&k=…`. Tout ce qui suit `#` n'est jamais envoyé au serveur.
- Chaque message est chiffré (AES-GCM) avant l'envoi. Le serveur Node ne voit que du texte illisible, le relaie à l'autre personne et ne stocke rien.
- 2 personnes maximum par salon. Fermer la page efface la discussion.

## Lancer en local
```bash
npm install
npm run build
npm start
```
Ouvrir http://localhost:3000, créer un salon, ouvrir le lien dans une fenêtre de navigation privée pour tester à deux.

Développement avec rechargement auto : `npm start` dans un terminal, `npm run dev` dans un autre (http://localhost:5173).

## Mettre en ligne
Il faut un hébergeur qui garde les WebSockets ouverts, **en HTTPS** (obligatoire pour le chiffrement) : Render, Railway, Fly.io ou un VPS. Vercel ne convient pas.
- Build : `npm install && npm run build`
- Start : `npm start` (le port est lu dans la variable `PORT`)

## Limites (à connaître)
- Le lien **est** la clé : quiconque l'obtient peut lire. Envoyez-le par un canal sûr.
- Il faut faire confiance à la personne qui héberge le site (elle pourrait modifier le code envoyé).
- L'hébergeur voit les adresses IP et l'heure des connexions, pas le contenu.
- Pas de confidentialité persistante (forward secrecy) ni de vérification d'identité.
- Code non audité. Pour des échanges vraiment sensibles, utilisez Signal.
