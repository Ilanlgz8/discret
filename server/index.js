// Serveur Discret : sert l'application et relaie les messages chiffrés.
// Il ne voit JAMAIS la clé (elle reste dans le #fragment du lien, côté navigateur),
// il ne stocke rien et n'écrit aucun message dans les logs.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'

const PORT = process.env.PORT || 3000
const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const MAX_MESSAGE = 64 * 1024          // 64 Ko par message chiffré
const MAX_PAR_SALON = 2                // discussion à deux
const LIMITE = { messages: 30, fenetreMs: 10_000 } // anti-spam par connexion

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
}

// En-têtes de sécurité : aucune ressource externe, pas de cadre, pas de referrer
const SECURITE = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
}

const server = http.createServer(async (req, res) => {
  try {
    let chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (chemin === '/') chemin = '/index.html'
    const fichier = normalize(join(DIST, chemin))
    if (!fichier.startsWith(DIST)) throw new Error('chemin interdit')
    const contenu = await readFile(fichier)
    res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES[extname(fichier)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(contenu)
  } catch {
    // Toute autre adresse renvoie l'application (le salon est dans le #fragment)
    try {
      const index = await readFile(join(DIST, 'index.html'))
      res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' })
      res.end(index)
    } catch {
      res.writeHead(500, SECURITE)
      res.end('Lancez d’abord « npm run build ».')
    }
  }
})

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE })
const salons = new Map() // idSalon -> Set de connexions (en mémoire seulement)

const envoyer = (ws, data) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(data))
const autres = (ws) => [...(salons.get(ws.salon) || [])].filter((x) => x !== ws)

function quitter(ws) {
  const membres = salons.get(ws.salon)
  if (!membres) return
  membres.delete(ws)
  autres(ws).forEach((x) => envoyer(x, { type: 'parti' }))
  if (membres.size === 0) salons.delete(ws.salon)
  ws.salon = null
}

wss.on('connection', (ws) => {
  ws.vivant = true
  ws.compteur = []
  ws.on('pong', () => { ws.vivant = true })

  ws.on('message', (brut) => {
    let m
    try { m = JSON.parse(brut) } catch { return }

    if (m.type === 'rejoindre' && typeof m.salon === 'string' && /^[A-Za-z0-9_-]{22}$/.test(m.salon) && !ws.salon) {
      const membres = salons.get(m.salon) || new Set()
      if (membres.size >= MAX_PAR_SALON) return envoyer(ws, { type: 'plein' })
      membres.add(ws)
      salons.set(m.salon, membres)
      ws.salon = m.salon
      envoyer(ws, { type: 'rejoint', presents: membres.size })
      autres(ws).forEach((x) => envoyer(x, { type: 'arrive' }))
      return
    }

    // Message chiffré : on vérifie seulement la forme, on ne peut pas lire le contenu
    if (m.type === 'msg' && ws.salon && typeof m.iv === 'string' && typeof m.ct === 'string' && m.iv.length <= 32) {
      const maintenant = Date.now()
      ws.compteur = ws.compteur.filter((t) => maintenant - t < LIMITE.fenetreMs)
      if (ws.compteur.length >= LIMITE.messages) return envoyer(ws, { type: 'lent' })
      ws.compteur.push(maintenant)
      autres(ws).forEach((x) => envoyer(x, { type: 'msg', iv: m.iv, ct: m.ct }))
    }
  })

  ws.on('close', () => quitter(ws))
})

// Coupe les connexions mortes toutes les 30 s
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.vivant) return ws.terminate()
    ws.vivant = false
    ws.ping()
  })
}, 30_000)

server.listen(PORT, () => console.log(`Discret en ligne sur le port ${PORT}`))
