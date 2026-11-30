// Service worker minimal : il rend l'app installable, sans RIEN mettre en cache
// (pour toujours avoir la dernière version et ne laisser aucun message sur l'appareil).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {}) // le navigateur gère normalement chaque requête
