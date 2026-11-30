// Fonction Vercel : POST /api/salon
import { traiter } from '../lib/api.js'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ erreur: 'methode' })
  try {
    const [statut, donnees] = await traiter(req.body)
    res.status(statut).json(donnees)
  } catch (e) {
    console.error('[discret] erreur API :', e?.name, String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, '[connexion masquée]'))
    res.status(500).json({ erreur: 'serveur' })
  }
}
