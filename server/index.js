// Serveur Node pour Render (et pour tester en local).
// - Sert l'application construite (dist) avec des en-têtes de sécurité.
// - /api/salon : la même API que sur Vercel (messages chiffrés gardés dans MongoDB).
// - /ws : WebSocket qui PRÉVIENT instantanément qu'il y a du nouveau (il ne transporte aucun message).
// Le serveur ne voit jamais la clé : elle reste dans le #fragment du lien, côté navigateur.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { traiter, estMembre, idValide, sante } from '../lib/api.js'

const PORT = process.env.PORT || 3000

// Stockage :
// 1. MONGODB_URI renseignée et joignable → le serveur parle directement à MongoDB (Vercel n'est pas utilisé).
// 2. Sinon, sur Render → il confie les messages (chiffrés) à l'API Vercel, déjà reliée à MongoDB (secours).
// 3. Sinon (en local) → stockage en mémoire.
const SECOURS = (process.env.API_DISTANTE || (process.env.RENDER ? 'https://discret-xi.vercel.app' : '')).replace(/\/+$/, '')
let DISTANTE = ''

async function choisirStockage() {
  if (process.env.MONGODB_URI) {
    const [statut, etat] = await sante()
    if (statut === 200) { DISTANTE = ''; return 'MongoDB (direct)' }
    console.error('[discret] MONGODB_URI ne marche pas :', etat.detail || etat.erreur)
  }
  DISTANTE = SECOURS
  return DISTANTE ? `API ${DISTANTE} (secours)` : 'mémoire'
}

async function appelerApi(corps) {
  if (!DISTANTE) return traiter(corps)
  const r = await fetch(`${DISTANTE}/api/salon`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(10_000),
  })
  return [r.status, await r.json().catch(() => ({ erreur: 'serveur' }))]
}

async function verifierMembre(salon, client) {
  if (!DISTANTE) return estMembre(salon, client)
  // "lire" avec une date dans le futur : ne renvoie aucun message, mais répond 200 seulement pour un membre
  const [statut] = await appelerApi({ action: 'lire', salon, client, depuis: 9e15 })
  return statut === 200
}

async function etatSante() {
  if (!DISTANTE) return sante()
  try {
    const r = await fetch(`${DISTANTE}/api/sante`, { signal: AbortSignal.timeout(10_000) })
    return [r.status, { ...(await r.json()), via: DISTANTE }]
  } catch (e) {
    return [502, { ok: false, via: DISTANTE, erreur: e?.name || 'Erreur' }]
  }
}
const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const SECURITE = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
}

// salon -> Set de connexions WebSocket ouvertes
const abonnes = new Map()
const envoyerWs = (ws, data) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(data))
const prevenir = (salon, data) => (abonnes.get(salon) || []).forEach((ws) => envoyerWs(ws, data))

// Dit à chaque appareil si l'AUTRE appareil est connecté en ce moment
function presence(salon) {
  const liste = [...(abonnes.get(salon) || [])]
  liste.forEach((ws) => envoyerWs(ws, { type: 'presence', autre: liste.some((x) => x.client !== ws.client) }))
}

const server = http.createServer(async (req, res) => {
  const chemin = new URL(req.url, 'http://x').pathname

  if (chemin === '/api/sante') {
    const [statut, donnees] = await etatSante()
    res.writeHead(statut, { ...SECURITE, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    return res.end(JSON.stringify(donnees))
  }

  if (chemin === '/api/salon') {
    if (req.method !== 'POST') {
      res.writeHead(405, { ...SECURITE, 'Content-Type': 'application/json' })
      return res.end('{"erreur":"methode"}')
    }
    let brut = ''
    for await (const morceau of req) {
      brut += morceau
      if (brut.length > 2_000_000) { res.writeHead(413); return res.end() }
    }
    let statut = 500, donnees = { erreur: 'serveur' }, corps = {}
    try {
      corps = JSON.parse(brut || '{}')
      ;[statut, donnees] = await appelerApi(corps)
    } catch (e) {
      console.error('[discret] erreur API :', e?.name, String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, '[connexion masquée]'))
    }
    res.writeHead(statut, { ...SECURITE, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(donnees))
    // Temps réel : on prévient les appareils connectés
    if (statut === 200 && corps.action === 'envoyer') prevenir(corps.salon, { type: 'nouveau' })
    if (statut === 200 && corps.action === 'effacer') prevenir(corps.salon, { type: 'efface' })
    return
  }

  try {
    const fichier = normalize(join(DIST, chemin === '/' ? 'index.html' : decodeURIComponent(chemin)))
    if (!fichier.startsWith(DIST)) throw new Error()
    const contenu = await readFile(fichier)
    // Le code de l'app (fichiers dont le nom change à chaque version) est gardé en cache par le navigateur
    const cache = chemin.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
      : chemin === '/sw.js' || extname(fichier) === '.html' ? 'no-cache'
      : 'public, max-age=86400'
    res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES[extname(fichier)] || 'application/octet-stream', 'Cache-Control': cache })
    res.end(contenu)
  } catch {
    try {
      res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' })
      res.end(await readFile(join(DIST, 'index.html')))
    } catch {
      res.writeHead(500).end('Lancez d’abord « npm run build ».')
    }
  }
})

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 })

wss.on('connection', (ws) => {
  ws.vivant = true
  ws.on('pong', () => { ws.vivant = true })

  ws.on('message', async (brut) => {
    let m
    try { m = JSON.parse(brut) } catch { return }
    // Un appareil s'abonne à SON salon : on vérifie qu'il en est bien membre
    if (m.type === 'suivre' && !ws.salon && idValide(m.salon) && idValide(m.client)) {
      try {
        if (!(await verifierMembre(m.salon, m.client))) return ws.close()
      } catch { return ws.close() }
      ws.salon = m.salon
      ws.client = m.client
      if (!abonnes.has(m.salon)) abonnes.set(m.salon, new Set())
      abonnes.get(m.salon).add(ws)
      presence(m.salon)
    }
  })

  ws.on('close', () => {
    const liste = abonnes.get(ws.salon)
    if (!liste) return
    liste.delete(ws)
    if (liste.size === 0) abonnes.delete(ws.salon)
    else presence(ws.salon)
  })
})

// Coupe les connexions mortes toutes les 30 s
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.vivant) return ws.terminate()
    ws.vivant = false
    ws.ping()
  })
}, 30_000).unref()

const mode = await choisirStockage()
server.listen(PORT, () => console.log(`Discret : http://localhost:${PORT} (stockage : ${mode})`))
