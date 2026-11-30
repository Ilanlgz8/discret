import { useEffect, useRef, useState } from 'react'
import { nouveauSalon, lireFragment, fragment, importerCle, chiffrer, dechiffrer, chiffrerOctets, identifiantClient } from './crypto.js'
import { IconeAppareil, IconeMicro, IconeEnvoyer, IconeCorbeille, preparerPhoto, useEnregistreur, memoriserLocal, minutes, Photo, Vocal } from './medias.jsx'

const ID_MEDIA = /^[0-9a-f-]{36}$/
// Transforme un message déchiffré en élément affichable (texte, photo ou vocal)
function versMessage(clair, base) {
  if (!clair) return null
  if (clair.k === 'photo' && ID_MEDIA.test(clair.m)) return { ...base, k: 'photo', m: clair.m, w: Number(clair.w) || 300, h: Number(clair.h) || 300 }
  if (clair.k === 'vocal' && ID_MEDIA.test(clair.m)) return { ...base, k: 'vocal', m: clair.m, mime: String(clair.mime || 'audio/mp4'), s: Number(clair.s) || 0 }
  if (typeof clair.t === 'string') return { ...base, k: 'texte', t: clair.t.slice(0, 2000) }
  return null
}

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
  const [agrandie, setAgrandie] = useState(null)
  const choixPhoto = useRef(null)
  const cle = useRef(null)
  const fil = useRef(null)
  const ecran = useRef(null)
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
    let enCours = false
    let encore = false
    let ws = null
    let tempsReel = false      // true quand le serveur (Render) prévient en direct par WebSocket
    let dejaConnecte = false
    let relance = null

    const lire = async (liste) => {
      const sortie = []
      for (const m of liste) {
        const msg = versMessage(await dechiffrer(cle.current, m), { moi: !!m.moi, d: Number(m.d), ct: m.ct })
        if (msg) sortie.push(msg)
      }
      return sortie
    }

    // Prochain relevé automatique :
    // - temps réel (Render) : le serveur prévient, simple vérification toutes les 30 s si la page est visible ;
    // - sinon (Vercel) : toutes les 3 s si la page est visible, AUCUN relevé quand l'onglet est caché.
    const planifier = () => {
      clearTimeout(minuterie)
      if (arret || document.hidden) return
      minuterie = setTimeout(relever, tempsReel ? 30000 : 3000)
    }

    const relever = async () => {
      if (arret) return
      if (enCours) { encore = true; return }   // un relevé à la fois
      enCours = true
      try {
        const [statut, r] = await api('lire', { depuis: depuis.current })
        if (fin(statut)) { arret = true; return }
        if (statut !== 200) throw new Error()
        const nouveaux = await lire(r.messages || [])
        if (nouveaux.length) {
          depuis.current = Math.max(depuis.current, ...nouveaux.map((m) => m.d))
          setMessages((l) => {
            const vus = new Set(l.map((x) => x.ct))
            return [...l, ...nouveaux.filter((x) => !vus.has(x.ct))]
          })
        }
        if (!tempsReel) setAutre(!!r.autre)
        setDuree(r.duree)
        setEtat('ok')
      } catch {
        setEtat('coupe')
      } finally {
        enCours = false
      }
      if (encore) { encore = false; return relever() }
      planifier()
    }

    // WebSocket : marche sur Render (serveur Node), échoue sans gêne sur Vercel
    const connecter = () => {
      if (arret) return
      try {
        ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`)
      } catch { return }
      ws.onopen = () => ws.send(JSON.stringify({ type: 'suivre', salon: salon.salon, client: client.current }))
      ws.onmessage = (e) => {
        let m
        try { m = JSON.parse(e.data) } catch { return }
        if (m.type === 'presence') {
          if (!tempsReel) { tempsReel = true; dejaConnecte = true; planifier() }
          setAutre(!!m.autre)
        }
        if (m.type === 'nouveau') relever()
        if (m.type === 'efface') { arret = true; setMessages([]); setEtat('efface') }
      }
      ws.onclose = () => {
        const etaitTempsReel = tempsReel
        tempsReel = false
        if (arret) return
        if (etaitTempsReel) relever()                       // on repasse aux relevés réguliers
        if (dejaConnecte) relance = setTimeout(connecter, 5000) // le serveur a redémarré : on se reconnecte
      }
    }

    const surVisibilite = () => { if (!document.hidden) relever(); else clearTimeout(minuterie) }

    ;(async () => {
      cle.current = await importerCle(salon.cle)
      try {
        const [statut] = await api('entrer')
        if (fin(statut)) return
      } catch { /* réessayé par relever() */ }
      relever()
      connecter()
      document.addEventListener('visibilitychange', surVisibilite)
    })()

    return () => {
      arret = true
      clearTimeout(minuterie)
      clearTimeout(relance)
      if (ws) ws.close()
      document.removeEventListener('visibilitychange', surVisibilite)
    }
  }, [salon])

  // Défile UNIQUEMENT la zone des messages (scrollIntoView faisait bouger toute la page sur mobile)
  const enBas = () => { if (fil.current) fil.current.scrollTop = fil.current.scrollHeight }
  useEffect(enBas, [messages])

  // Mobile : la conversation prend exactement la partie visible de l'écran, clavier ouvert ou fermé,
  // pour que la zone de saisie reste collée au-dessus du clavier.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const ajuster = () => {
      const el = ecran.current
      if (!el) return
      el.style.height = `${vv.height}px`
      el.style.transform = `translateY(${vv.offsetTop}px)`
      enBas()
    }
    ajuster()
    vv.addEventListener('resize', ajuster)
    vv.addEventListener('scroll', ajuster)
    return () => { vv.removeEventListener('resize', ajuster); vv.removeEventListener('scroll', ajuster) }
  }, [])

  // Envoie un contenu déjà prêt (objet chiffré) et l'ajoute une seule fois à la conversation
  const publier = async (contenu) => {
    const paquet = await chiffrer(cle.current, contenu)
    const [statut, r] = await api('envoyer', paquet)
    if (fin(statut)) return false
    if (statut !== 200) throw new Error()
    const msg = versMessage(contenu, { moi: true, d: r.d, ct: paquet.ct })
    setMessages((l) => (l.some((x) => x.ct === paquet.ct) ? l : [...l, msg]))
    return true
  }

  const envoyer = async (e) => {
    e.preventDefault()
    const t = texte.trim()
    if (!t || etat !== 'ok' || envoi) return
    setEnvoi(true)
    try {
      if (await publier({ t })) { setTexte(''); setInfo('') }
    } catch {
      setInfo('Message non envoyé, vérifiez la connexion et réessayez.')
    } finally {
      setEnvoi(false)
    }
  }

  // Photo ou vocal : les octets sont chiffrés, déposés, puis un message (chiffré) y fait référence
  const envoyerMedia = async (blob, contenu) => {
    setEnvoi(true)
    setInfo(contenu.k === 'photo' ? 'Envoi de la photo…' : 'Envoi du vocal…')
    try {
      const chiffre = await chiffrerOctets(cle.current, await blob.arrayBuffer())
      const [statut, r] = await api('deposer', chiffre)
      if (fin(statut)) return
      if (statut !== 200) throw new Error()
      memoriserLocal(r.id, blob)
      if (await publier({ ...contenu, m: r.id })) setInfo('')
    } catch {
      setInfo(contenu.k === 'photo' ? 'Photo non envoyée, réessayez.' : 'Vocal non envoyé, réessayez.')
    } finally {
      setEnvoi(false)
    }
  }

  const surPhoto = async (e) => {
    const fichier = e.target.files?.[0]
    e.target.value = ''
    if (!fichier) return
    try {
      const { blob, w, h } = await preparerPhoto(fichier)
      await envoyerMedia(blob, { k: 'photo', w, h })
    } catch {
      setInfo('Impossible de lire cette photo.')
    }
  }

  const vocal = useEnregistreur(({ blob, mime, s }) => envoyerMedia(blob, { k: 'vocal', mime, s }))
  const lancerVocal = async () => {
    setInfo('')
    try { await vocal.demarrer() } catch (err) {
      setInfo(err?.name === 'NotAllowedError' ? 'Autorisez le micro pour envoyer un vocal.' : (err?.message || 'Micro indisponible.'))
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
    <main className="page chat" ref={ecran}>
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

      <section className="fil" aria-live="polite" ref={fil}>
        {messages.length === 0 && etat === 'ok' && (
          <p className="vide">Aucun message. Effacement automatique après {duree} jour{duree > 1 ? 's' : ''} sans activité.</p>
        )}
        {messages.map((m, i) => (
          <div key={m.ct || i} className={'bulle ' + (m.moi ? 'moi' : 'autre') + (m.k !== 'texte' ? ' media' : '')}>
            {m.k === 'texte' && <p>{m.t}</p>}
            {m.k === 'photo' && <Photo m={m} cle={cle} api={api} ouvrir={setAgrandie} charge={enBas} />}
            {m.k === 'vocal' && <Vocal m={m} cle={cle} api={api} />}
            <span>{heure(m.d)}</span>
          </div>
        ))}
      </section>

      {info && <p className="info">{info}</p>}

      {vocal.enCours ? (
        <div className="saisie enregistrement">
          <button type="button" className="icone-btn" onClick={vocal.annuler} aria-label="Annuler le vocal"><IconeCorbeille /></button>
          <span className="rec-point" aria-hidden="true" />
          <span className="rec-temps">{minutes(vocal.secondes)} / {minutes(120)}</span>
          <button type="button" className="icone-btn envoyer" onClick={vocal.envoyer} aria-label="Envoyer le vocal"><IconeEnvoyer /></button>
        </div>
      ) : (
        <form className="saisie" onSubmit={envoyer}>
          <input ref={choixPhoto} type="file" accept="image/*" className="cache" onChange={surPhoto} tabIndex={-1} />
          <button type="button" className="icone-btn" disabled={etat !== 'ok' || envoi} onClick={() => choixPhoto.current.click()} aria-label="Envoyer une photo">
            <IconeAppareil />
          </button>
          <label htmlFor="message" className="cache">Message</label>
          <textarea id="message" rows={1} maxLength={MAX_TEXTE} value={texte} placeholder={etat === 'ok' ? 'Votre message' : 'Connexion…'}
            disabled={etat !== 'ok'} onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyer(e) }} />
          {texte.trim() ? (
            <button type="submit" className="icone-btn envoyer" disabled={etat !== 'ok' || envoi} aria-label="Envoyer"><IconeEnvoyer /></button>
          ) : (
            <button type="button" className="icone-btn" disabled={etat !== 'ok' || envoi} onClick={lancerVocal} aria-label="Enregistrer un vocal"><IconeMicro /></button>
          )}
        </form>
      )}

      {agrandie && (
        <button type="button" className="visionneuse" onClick={() => setAgrandie(null)} aria-label="Fermer la photo">
          <img src={agrandie} alt="Photo en grand" />
        </button>
      )}
    </main>
  )
}
