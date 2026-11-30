// Fonction Vercel : GET /api/sante (diagnostic de la base)
import { sante } from '../lib/api.js'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const [statut, donnees] = await sante()
  res.status(statut).json(donnees)
}
