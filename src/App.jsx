import { useEffect, useRef, useState } from 'react'
import { nouveauSalon, lireFragment, fragment, importerCle, chiffrer, dechiffrer } from './crypto.js'

const MAX_TEXTE = 2000
const heure = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

// Le salon est lu une seule fois au chargement, puis la clé est retirée de la barre d'adresse.
const salonDuLien = typeof window !== 'undefined' ? lireFragment(window.location.hash) : null
if (salonDuLien) window.history.replaceState(null, '', window.location.pathname)

export default function App() {
  const [salon, setSalon] = useState(salonDuLien)
  const [createur, setCreateur] = useState(false)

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
        <p className="intro">Un salon privé pour deux personnes, chiffré de bout en bout. Pas de compte, rien n’est enregistré.</p>
        <button type="button" className="btn principal" onClick={() => { setSalon(nouveauSalon()); setCreateur(true) }}>
          Créer un salon privé
        </button>
        <ul className="points">
          <li>La clé de chiffrement est dans le lien et ne passe jamais par le serveur.</li>
          <li>Le serveur relaie des messages illisibles et ne garde rien.</li>
          <li>Fermer la page efface toute la discussion.</li>
        </ul>
      </main>
    )
  }

  return <Salon salon={salon} createur={createur} onQuitter={() => { setSalon(null); setCreateur(false) }} />
}

function Salon({ salon, createur, onQuitter }) {
  const [etat, setEtat] = useState('connexion') // connexion | attente | ensemble | parti | plein | coupe
  const [messages, setMessages] = useState([])
  const [texte, setTexte] = useState('')
  const [copie, setCopie] = useState(false)
  const [info, setInfo] = useState('')
  const ws = useRef(null)
  const cle = useRef(null)
  const bas = useRef(null)
  const lien = window.location.origin + window.location.pathname + fragment(salon)

  useEffect(() => {
    let ferme = false
    ;(async () => {
      cle.current = await importerCle(salon.cle)
      const socket = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`)
      ws.current = socket
      socket.onopen = () => socket.send(JSON.stringify({ type: 'rejoindre', salon: salon.salon }))
      socket.onmessage = async (e) => {
        let m
        try { m = JSON.parse(e.data) } catch { return }
        if (m.type === 'rejoint') setEtat(m.presents >= 2 ? 'ensemble' : 'attente')
        if (m.type === 'arrive') setEtat('ensemble')
        if (m.type === 'parti') setEtat('parti')
        if (m.type === 'plein') setEtat('plein')
        if (m.type === 'lent') setInfo('Trop de messages d’un coup, patientez quelques secondes.')
        if (m.type === 'msg') {
          const clair = await dechiffrer(cle.current, m)
          if (!clair || typeof clair.t !== 'string') return // message illisible : ignoré
          setMessages((l) => [...l, { moi: false, t: clair.t.slice(0, MAX_TEXTE), d: Number(clair.d) || Date.now() }])
        }
      }
      socket.onclose = () => { if (!ferme) setEtat((s) => (s === 'plein' ? s : 'coupe')) }
    })()
    return () => { ferme = true; ws.current && ws.current.close() }
  }, [salon])

  useEffect(() => { bas.current && bas.current.scrollIntoView({ block: 'end' }) }, [messages])

  const envoyer = async (e) => {
    e.preventDefault()
    const t = texte.trim()
    if (!t || etat !== 'ensemble') return
    const d = Date.now()
    const paquet = await chiffrer(cle.current, { t, d })
    ws.current.send(JSON.stringify({ type: 'msg', ...paquet }))
    setMessages((l) => [...l, { moi: true, t, d }])
    setTexte('')
    setInfo('')
  }

  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); setCopie(true) } catch { setCopie(false) }
  }

  const statut = {
    connexion: 'Connexion…',
    attente: 'En attente de l’autre personne',
    ensemble: 'Connecté, chiffré de bout en bout',
    parti: 'L’autre personne est partie',
    plein: 'Ce salon est déjà complet (2 personnes)',
    coupe: 'Connexion perdue',
  }[etat]

  return (
    <main className="page chat">
      <header className="barre">
        <span className="logo petit">Discret</span>
        <span className={'statut ' + etat}>{statut}</span>
        <button type="button" className="btn discret" onClick={() => { setMessages([]); onQuitter() }}>Quitter</button>
      </header>

      {createur && etat === 'attente' && (
        <section className="partage">
          <p><strong>Envoyez ce lien à la personne</strong>, par un moyen sûr. Toute personne qui a le lien peut rejoindre le salon.</p>
          <div className="lien">
            <input readOnly value={lien} aria-label="Lien secret du salon" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn principal" onClick={copier}>{copie ? 'Copié' : 'Copier'}</button>
          </div>
          <p className="note">Gardez cette page ouverte : si vous la fermez, le salon disparaît.</p>
        </section>
      )}

      <section className="fil" aria-live="polite">
        {messages.length === 0 && etat === 'ensemble' && <p className="vide">Vous pouvez écrire. Rien n’est enregistré.</p>}
        {messages.map((m, i) => (
          <div key={i} className={'bulle ' + (m.moi ? 'moi' : 'autre')}>
            <p>{m.t}</p>
            <span>{heure(m.d)}</span>
          </div>
        ))}
        <div ref={bas} />
      </section>

      {info && <p className="info">{info}</p>}

      <form className="saisie" onSubmit={envoyer}>
        <label htmlFor="message" className="cache">Message</label>
        <textarea id="message" rows={1} maxLength={MAX_TEXTE} value={texte} placeholder={etat === 'ensemble' ? 'Votre message' : 'En attente…'}
          disabled={etat !== 'ensemble'} onChange={(e) => setTexte(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyer(e) }} />
        <button type="submit" className="btn principal" disabled={etat !== 'ensemble' || !texte.trim()}>Envoyer</button>
      </form>
    </main>
  )
}
