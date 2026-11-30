// Serveur LOCAL uniquement (sur Vercel, c'est api/salon.js qui est utilisé).
// Sert l'application construite (dist) et l'API /api/salon.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { traiter } from '../lib/api.js'

const PORT = process.env.PORT || 3000
const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }
const SECURITE = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

http.createServer(async (req, res) => {
  const chemin = new URL(req.url, 'http://x').pathname

  if (chemin === '/api/salon') {
    let brut = ''
    for await (const morceau of req) { brut += morceau; if (brut.length > 64_000) return res.writeHead(413).end() }
    let statut = 500, donnees = { erreur: 'serveur' }
    try { [statut, donnees] = await traiter(JSON.parse(brut || '{}')) } catch {}
    res.writeHead(req.method === 'POST' ? statut : 405, { ...SECURITE, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    return res.end(JSON.stringify(donnees))
  }

  try {
    const fichier = normalize(join(DIST, chemin === '/' ? 'index.html' : decodeURIComponent(chemin)))
    if (!fichier.startsWith(DIST)) throw new Error()
    const contenu = await readFile(fichier)
    res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES[extname(fichier)] || 'application/octet-stream' })
    res.end(contenu)
  } catch {
    try {
      res.writeHead(200, { ...SECURITE, 'Content-Type': TYPES['.html'] })
      res.end(await readFile(join(DIST, 'index.html')))
    } catch {
      res.writeHead(500).end('Lancez d’abord « npm run build ».')
    }
  }
}).listen(PORT, () => console.log(`Discret en local : http://localhost:${PORT} (${process.env.MONGODB_URI ? 'MongoDB' : 'stockage en mémoire'})`))
