import { useEffect, useRef, useState } from 'react'
import { nouveauSalon, lireFragment, fragment, importerCle, chiffrer, dechiffrer, identifiantClient } from './crypto.js'

const MAX_TEXTE = 2000
const heure = (ms) => {
  const d = new Date(ms)
  const auj = new Date().toDateString() === d.toDateString()
  return auj
    ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export default function App() {
  const [salon, setSalon] = useState(() => lireFragment(window.location.hash))
  const [createur, setCreateur] = useState(false)

  useEffect(() => {
    const surChangement = () => setSalon(lireFragment(window.location.hash))
    window.addEventListener('hashchange', surChangement)
    return () => window.removeEventListener('hashchange', surChangement)
  }, [])

  if (!window.isSecureContext || !window.crypto?.subtle) {
    return (
      <main className="page centre">
        <h1 className="logo">Discret</h1>
        <p className="alerte">Ce navigateur ne permet pas le chiffrement ici. Ouvrez le site en HTTPS (ou sur localhost).</p>
      </main>
    )
  }

  if (!salon) {
    return (
      <main className="page centre">
        <h1 className="logo">Discret</h1>
        <p className="intro">Une conversation privée à deux, chiffrée de bout en bout. Pas de compte, pas de numéro.</p>
        <button type="button" className="btn principal" onClick={() => {
          const s = nouveauSalon()
          window.history.replaceState(null, '', fragment(s))
          setSalon(s); setCreateur(true)
        }}>
          Créer une conversation
        </button>
        <ul className="points">
          <li>La clé de chiffrement est dans le lien et ne passe jamais par le serveur.</li>
          <li>Le serveur garde les messages chiffrés, illisibles pour lui, pour que l’autre les reçoive même s’il n’était pas connecté.</li>
          <li>Seuls les 2 premiers appareils qui ouvrent le lien peuvent entrer.</li>
          <li>Tout s’efface après quelques jours sans message, ou tout de suite avec « Supprimer ».</li>
        </ul>
      </main>
    )
  }

  const quitter = () => { window.history.replaceState(null, '', window.location.pathname); setSalon(null); setCreateur(false) }
  return <Salon key={salon.salon} salon={salon} createur={createur} onQuitter={quitter} />
}

function Salon({ salon, createur, onQuitter }) {
  const [etat, setEtat] = useState('connexion') // connexion | ok | plein | coupe | efface
  const [autre, setAutre] = useState(false)
  const [messages, setMessages] = useState([])
  const [duree, setDuree] = useState(null)
  const [texte, setTexte] = useState('')
  const [partage, setPartage] = useState(createur)
  const [copie, setCopie] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const [info, setInfo] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const cle = useRef(null)
  const bas = useRef(null)
  const client = useRef(identifiantClient())
  const depuis = useRef(0)
  const lien = window.location.origin + window.location.pathname + fragment(salon)

  // Appel à l'API : renvoie [statut, données]
  const api = async (action, extra = {}) => {
    const r = await fetch('/api/salon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, salon: salon.salon, client: client.current, ...extra }),
    })
    return [r.status, await r.json().catch(() => ({}))]
  }
  const fin = (statut) => {
    if (statut === 403) { setEtat('plein'); return true }
    if (statut === 410) { setMessages([]); setEtat('efface'); return true }
    return false
  }

  useEffect(() => {
    let arret = false
    let minuterie = null

    const lire = async (liste) => {
      const sortie = []
      for (const m of liste) {
        const clair = await dechiffrer(cle.current, m)
        if (clair && typeof clair.t === 'string') sortie.push({ moi: !!m.moi, t: clair.t.slice(0, MAX_TEXTE), d: Number(m.d), ct: m.ct })
      }
      return sortie
    }

    // Demande les nouveaux messages : toutes les 2 s si la page est visible, 15 s sinon
    const relever = async () => {
      if (arret) return
      try {
        const [statut, r] = await api('lire', { depuis: depuis.current })
        if (fin(statut)) return
        if (statut !== 200) throw new Error()
        const nouveaux = await lire(r.messages || [])
        if (nouveaux.length) {
          depuis.current = Math.max(depuis.current, ...nouveaux.map((m) => m.d))
          setMessages((l) => {
            const vus = new Set(l.map((x) => x.ct))
            return [...l, ...nouveaux.filter((x) => !vus.has(x.ct))]
          })
        }
        setAutre(!!r.autre)
        setDuree(r.duree)
        setEtat('ok')
      } catch {
        setEtat('coupe')
      }
      if (!arret) minuterie = setTimeout(relever, document.hidden ? 15000 : 2000)
    }
    const surVisibilite = () => { if (!document.hidden) { clearTimeout(minuterie); relever() } }

    ;(async () => {
      cle.current = await importerCle(salon.cle)
      try {
        const [statut] = await api('entrer')
        if (fin(statut)) return
      } catch { /* réessayé par relever() */ }
      relever()
      document.addEventListener('visibilitychange', surVisibilite)
    })()

    return () => { arret = true; clearTimeout(minuterie); document.removeEventListener('visibilitychange', surVisibilite) }
  }, [salon])

  useEffect(() => { bas.current && bas.current.scrollIntoView({ block: 'end' }) }, [messages])

  const envoyer = async (e) => {
    e.preventDefault()
    const t = texte.trim()
    if (!t || etat !== 'ok' || envoi) return
    setEnvoi(true)
    try {
      const paquet = await chiffrer(cle.current, { t })
      const [statut, r] = await api('envoyer', paquet)
      if (fin(statut)) return
      if (statut !== 200) throw new Error()
      // Le relevé automatique a pu ramener ce message pendant l'envoi : on ne l'ajoute qu'une fois
      setMessages((l) => (l.some((x) => x.ct === paquet.ct) ? l : [...l, { moi: true, t, d: r.d, ct: paquet.ct }]))
      setTexte('')
      setInfo('')
    } catch {
      setInfo('Message non envoyé, vérifiez la connexion et réessayez.')
    } finally {
      setEnvoi(false)
    }
  }

  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); setCopie(true) } catch { setCopie(false) }
  }

  const supprimer = async () => {
    if (!confirmer) return setConfirmer(true)
    setConfirmer(false)
    try { await api('effacer') } catch {}
    setMessages([]); setEtat('efface')
  }

  const statut = {
    connexion: 'Connexion…',
    ok: autre ? 'L’autre personne est en ligne' : 'L’autre personne est hors ligne, elle recevra vos messages plus tard',
    plein: 'Accès refusé : cette conversation appartient déjà à 2 appareils',
    coupe: 'Connexion perdue, nouvel essai…',
    efface: 'Conversation supprimée',
  }[etat]

  if (etat === 'plein' || etat === 'efface') {
    return (
      <main className="page centre">
        <h1 className="logo">Discret</h1>
        <p className="alerte">{statut}</p>
        <button type="button" className="btn principal" onClick={onQuitter}>Retour à l’accueil</button>
      </main>
    )
  }

  return (
    <main className="page chat">
      <header className="barre">
        <span className="logo petit">Discret</span>
        <span className={'statut ' + (etat === 'ok' ? (autre ? 'ensemble' : 'seul') : etat)}>{statut}</span>
        <div className="actions">
          <button type="button" className="btn discret" onClick={() => setPartage((v) => !v)}>Lien</button>
          <button type="button" className={'btn discret' + (confirmer ? ' danger' : '')} onClick={supprimer} onBlur={() => setConfirmer(false)}>
            {confirmer ? 'Confirmer la suppression' : 'Supprimer'}
          </button>
          <button type="button" className="btn discret" onClick={onQuitter}>Quitter</button>
        </div>
      </header>

      {partage && (
        <section className="partage">
          <p><strong>Lien secret de la conversation.</strong> Envoyez-le à la personne par un moyen sûr, et gardez-le (favori) pour revenir plus tard.</p>
          <div className="lien">
            <input readOnly value={lien} aria-label="Lien secret de la conversation" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn principal" onClick={copier}>{copie ? 'Copié' : 'Copier'}</button>
          </div>
          <p className="note">Seuls les 2 premiers appareils qui ouvrent ce lien pourront entrer.</p>
        </section>
      )}

      <section className="fil" aria-live="polite">
        {messages.length === 0 && etat === 'ok' && (
          <p className="vide">Aucun message. Effacement automatique après {duree} jour{duree > 1 ? 's' : ''} sans activité.</p>
        )}
        {messages.map((m, i) => (
          <div key={m.ct || i} className={'bulle ' + (m.moi ? 'moi' : 'autre')}>
            <p>{m.t}</p>
            <span>{heure(m.d)}</span>
          </div>
        ))}
        <div ref={bas} />
      </section>

      {info && <p className="info">{info}</p>}

      <form className="saisie" onSubmit={envoyer}>
        <label htmlFor="message" className="cache">Message</label>
        <textarea id="message" rows={1} maxLength={MAX_TEXTE} value={texte} placeholder={etat === 'ok' ? 'Votre message' : 'Connexion…'}
          disabled={etat !== 'ok'} onChange={(e) => setTexte(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyer(e) }} />
        <button type="submit" className="btn principal" disabled={etat !== 'ok' || !texte.trim()}>Envoyer</button>
      </form>
    </main>
  )
}
