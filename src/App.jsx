import { useEffect, useRef, useState } from 'react'
import {
  nouveauSalon, lireFragment, fragment, fragmentPerso, adopterIdentifiant,
  importerCle, chiffrer, dechiffrer, chiffrerOctets, identifiantClient,
} from './crypto.js'
import {
  IconeAppareil, IconeMicro, IconeEnvoyer, IconeCorbeille, IconeRetour, IconeLien, IconePalette,
  IconeRepondre, IconeCopier, IconeFermer, IconePlus, IconeCrayon, IconeMiroir, IconeMinuteur,
  preparerPhoto, useEnregistreur, memoriserLocal, minutes, Photo, Vocal,
} from './medias.jsx'
import { lireConversations, memoriser, oublier } from './local.js'
import { THEMES, THEME_DEFAUT, REACTIONS, EPHEMERES, ORDRE_EPHEMERES } from './themes.js'
import { oublierSalon, oublierMedia } from './cache.js'
import Visionneuse from './visionneuse.jsx'

// Temps restant avant effacement, en clair
const restant = (fin) => {
  const ms = fin - Date.now()
  if (ms <= 0) return 'bientôt'
  const h = Math.round(ms / 3600000)
  if (h >= 48) return `${Math.round(h / 24)} j`
  if (h >= 1) return `${h} h`
  return `${Math.max(1, Math.round(ms / 60000))} min`
}
const oublierTout = (salon) => { oublier(salon); oublierSalon(salon) }

const MAX_TEXTE = 2000
const ID_MEDIA = /^[0-9a-f-]{36}$/
const ID_MSG = /^[A-Za-z0-9_-]{16}$/

const heure = (ms) => {
  const d = new Date(ms)
  return new Date().toDateString() === d.toDateString()
    ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}
const jour = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const apercuDe = (m) => (m.k === 'photo' ? 'Photo' : m.k === 'vocal' ? 'Message vocal' : (m.t || '').slice(0, 90))
const memeJour = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()
function libelleJour(ms) {
  const d = new Date(ms), auj = new Date()
  const hier = new Date(auj); hier.setDate(auj.getDate() - 1)
  if (memeJour(d, auj)) return 'Aujourd’hui'
  if (memeJour(d, hier)) return 'Hier'
  const txt = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', ...(d.getFullYear() !== auj.getFullYear() && { year: 'numeric' }) })
  return txt.charAt(0).toUpperCase() + txt.slice(1)
}
// Rend les liens http(s) cliquables, sans jamais interpréter de HTML
function avecLiens(t) {
  return t.split(/(https?:\/\/[^\s<>"]+)/g).map((bout, i) => (i % 2
    ? <a key={i} href={bout} target="_blank" rel="noopener noreferrer nofollow">{bout}</a>
    : bout))
}
const estInstallee = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true

// Transforme un contenu déchiffré en élément de la conversation.
// base = { id (iv du message), moi, d, ct }
function versElement(c, base) {
  if (!c || typeof c !== 'object') return null
  if (c.k === 'photo' && ID_MEDIA.test(c.m)) return { ...base, k: 'photo', m: c.m, w: Number(c.w) || 300, h: Number(c.h) || 300 }
  if (c.k === 'vocal' && ID_MEDIA.test(c.m)) return { ...base, k: 'vocal', m: c.m, mime: String(c.mime || 'audio/mp4'), s: Number(c.s) || 0 }
  if (c.k === 'reac' && ID_MSG.test(c.r) && (c.e === '' || REACTIONS.includes(c.e))) return { ...base, k: 'reac', r: c.r, e: c.e }
  if (c.k === 'theme' && THEMES[c.v]) return { ...base, k: 'theme', v: c.v }
  if (c.k === 'ephem' && EPHEMERES[c.v]) return { ...base, k: 'ephem', v: String(c.v) }
  if (c.k === 'modif' && ID_MSG.test(c.r) && typeof c.t === 'string' && c.t.trim()) return { ...base, k: 'modif', r: c.r, t: c.t.slice(0, MAX_TEXTE) }
  if (c.k === 'suppr' && ID_MSG.test(c.r)) return { ...base, k: 'suppr', r: c.r }
  if (typeof c.t === 'string') {
    const rep = c.rep && ID_MSG.test(c.rep.r) ? { r: c.rep.r, a: String(c.rep.a || '').slice(0, 90) } : null
    return { ...base, k: 'texte', t: c.t.slice(0, MAX_TEXTE), rep }
  }
  return null
}

// ======================================================================
export default function App() {
  const [salon, setSalon] = useState(() => ouvrirDepuisAdresse())

  useEffect(() => {
    const surChangement = () => setSalon(ouvrirDepuisAdresse())
    window.addEventListener('hashchange', surChangement)
    return () => window.removeEventListener('hashchange', surChangement)
  }, [])

  if (NOUVELLE_ADRESSE && NOUVELLE_ADRESSE !== window.location.origin) return <main className="page accueil"><p className="intro">Redirection…</p></main>

  if (!window.isSecureContext || !window.crypto?.subtle) {
    return (
      <main className="page accueil">
        <h1 className="logo">Zara</h1>
        <p className="alerte">Ce navigateur ne permet pas le chiffrement ici. Ouvrez le site en HTTPS.</p>
      </main>
    )
  }

  const ouvrir = (s) => { window.location.hash = fragment(s).slice(1) }
  const quitter = () => { window.history.replaceState(null, '', window.location.pathname); setSalon(null) }

  if (!salon) return <Accueil ouvrir={ouvrir} />
  return <Salon key={salon.salon} salon={salon} onQuitter={quitter} />
}

// Déménagement : si l'app a une nouvelle adresse, l'ancienne y renvoie automatiquement
// en transmettant l'identité de cet appareil (sinon il serait compté comme un 3e appareil).
const NOUVELLE_ADRESSE = (import.meta.env.VITE_NOUVELLE_ADRESSE || '').replace(/\/+$/, '')
function demenager() {
  if (!NOUVELLE_ADRESSE || NOUVELLE_ADRESSE === window.location.origin) return false
  const s = lireFragment(window.location.hash)
  window.location.replace(NOUVELLE_ADRESSE + '/' + (s ? fragmentPerso(s) : ''))
  return true
}

// Lit le lien ; un lien perso (&a=) fait reprendre l'identité de l'autre appareil, puis on l'efface de l'adresse
function ouvrirDepuisAdresse() {
  if (demenager()) return null
  const s = lireFragment(window.location.hash)
  if (!s) return null
  if (s.appareil) {
    adopterIdentifiant(s.appareil)
    window.history.replaceState(null, '', window.location.pathname + fragment(s))
  }
  return { salon: s.salon, cle: s.cle }
}

// ======================================================================
function Accueil({ ouvrir }) {
  const [liste, setListe] = useState(lireConversations)
  const [lien, setLien] = useState('')
  const [erreur, setErreur] = useState('')
  const [aOublier, setAOublier] = useState(null)

  const rejoindre = (e) => {
    e.preventDefault()
    const s = lireFragment(lien.trim())
    if (!s) return setErreur('Ce lien n’est pas un lien valide.')
    if (s.appareil) adopterIdentifiant(s.appareil)
    ouvrir(s)
  }

  return (
    <main className="page accueil">
      <header className="accueil-tete">
        <img src="/icone-192.png" alt="" className="accueil-icone" width="56" height="56" />
        <div>
          <h1 className="logo">Zara</h1>
          <p className="intro">Conversations privées à deux, chiffrées de bout en bout.</p>
        </div>
      </header>

      <button type="button" className="btn principal grand" onClick={() => ouvrir(nouveauSalon())}>
        <IconePlus /> Nouvelle conversation
      </button>

      {liste.length > 0 && (
        <section className="carte">
          <h2>Mes conversations</h2>
          <ul className="conversations">
            {liste.map((c) => (
              <li key={c.salon}>
                <button type="button" className="conv" onClick={() => ouvrir(c)}>
                  <span className={'pastille ' + (THEMES[c.theme] ? 'apercu-' + c.theme : 'apercu-minuit')} aria-hidden="true" />
                  <span className="conv-texte">
                    <strong>Conversation du {jour(c.cree)}</strong>
                    <small>Ouverte le {jour(c.vu)}</small>
                  </span>
                </button>
                <button type="button" className={'mini ' + (aOublier === c.salon ? 'danger' : '')}
                  onClick={() => { if (aOublier !== c.salon) return setAOublier(c.salon); oublier(c.salon); setListe(lireConversations()); setAOublier(null) }}
                  onBlur={() => setAOublier(null)}>
                  {aOublier === c.salon ? 'Retirer ?' : 'Retirer'}
                </button>
              </li>
            ))}
          </ul>
          <p className="note">« Retirer » l’enlève seulement de cet appareil.</p>
        </section>
      )}

      <form className="carte" onSubmit={rejoindre}>
        <h2>Rejoindre avec un lien</h2>
        <div className="ligne-lien">
          <input value={lien} onChange={(e) => { setLien(e.target.value); setErreur('') }} placeholder="Colle le lien ici" aria-label="Lien de la conversation" />
          <button type="submit" className="btn principal" disabled={!lien.trim()}>Ouvrir</button>
        </div>
        {erreur && <p className="alerte">{erreur}</p>}
      </form>

      {!estInstallee() && (
        <section className="carte discret-info">
          <h2>Installer l’app</h2>
          <p><strong>iPhone :</strong> dans Safari, bouton Partager → « Sur l’écran d’accueil ».</p>
          <p><strong>Android :</strong> menu ⋮ de Chrome → « Installer l’application ».</p>
          <p className="note">Dans l’app installée, ouvre tes conversations avec ton <strong>lien perso</strong> (bouton lien dans une conversation).</p>
        </section>
      )}
    </main>
  )
}

// ======================================================================
function Salon({ salon, onQuitter }) {
  const [etat, setEtat] = useState('connexion') // connexion | ok | plein | coupe | efface
  const [autre, setAutre] = useState(false)
  const [messages, setMessages] = useState([])
  const [reacs, setReacs] = useState({})          // id message -> { moi: '❤️', autre: '😂' }
  const [theme, setTheme] = useState(() => lireConversations().find((c) => c.salon === salon.salon)?.theme || THEME_DEFAUT)
  const [ephem, setEphem] = useState(() => lireConversations().find((c) => c.salon === salon.salon)?.ephem || 'off')
  const ephemD = useRef(0)
  const vusSignales = useRef(new Set())
  const evenementsAVoir = useRef([]) // réactions/modifs éphémères « après lecture » reçues
  const [vuTic, setVuTic] = useState(0)
  const [duree, setDuree] = useState(null)
  const [texte, setTexte] = useState('')
  const [feuille, setFeuille] = useState(null)    // null | 'lien' | 'theme' | 'supprimer'
  const [menu, setMenu] = useState(null)          // message ciblé par un appui long
  const [reponse, setReponse] = useState(null)    // message auquel on répond
  const [edition, setEdition] = useState(null)    // message en cours de modification
  const [modifs, setModifs] = useState({})        // id -> { t, moi, d }
  const [supprimes, setSupprimes] = useState({})  // id -> { moi }
  const [nonLus, setNonLus] = useState(0)
  const [loinDuBas, setLoinDuBas] = useState(false)
  const [apercu, setApercu] = useState(null)      // photos choisies : { liste: [{ fichier, url, miroir }], i }
  const [copie, setCopie] = useState('')
  const [info, setInfo] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const [agrandie, setAgrandie] = useState(null)
  const choixPhoto = useRef(null)
  const saisie = useRef(null)
  const cle = useRef(null)
  const fil = useRef(null)
  const ecran = useRef(null)
  const client = useRef(identifiantClient())
  const depuis = useRef(0)
  const themeD = useRef(0)
  const premierChargement = useRef(true)
  const presDuBas = useRef(true)
  const lien = window.location.origin + '/' + fragment(salon)
  const lienPerso = window.location.origin + '/' + fragmentPerso(salon)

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
    if (statut === 410) { oublierTout(salon.salon); setMessages([]); setEtat('efface'); return true }
    return false
  }

  // Range les éléments reçus : messages affichés, réactions, changements de thème
  const integrer = (elements) => {
    const affiches = []
    for (const el of [...elements].sort((a, b) => a.d - b.d)) {
      if (el.apresVu && !el.moi && ['reac', 'modif', 'suppr'].includes(el.k)) { evenementsAVoir.current.push(el.id); setVuTic((x) => x + 1) }
      if (el.k === 'modif') {
        setModifs((x) => (x[el.r] && x[el.r].d > el.d ? x : { ...x, [el.r]: { t: el.t, moi: el.moi, d: el.d } }))
      } else if (el.k === 'suppr') {
        setSupprimes((x) => ({ ...x, [el.r]: { moi: el.moi } }))
      } else if (el.k === 'reac') {
        setReacs((r) => ({ ...r, [el.r]: { ...r[el.r], [el.moi ? 'moi' : 'autre']: el.e } }))
      } else if (el.k === 'ephem') {
        if (el.d >= ephemD.current) { ephemD.current = el.d; setEphem(el.v); memoriser(salon, { ephem: el.v }) }
        affiches.push({ ...el, k: 'note', t: el.v === 'off'
          ? `${el.moi ? 'Vous avez' : 'L’autre a'} désactivé les messages éphémères`
          : `${el.moi ? 'Vous avez' : 'L’autre a'} activé les messages éphémères : ${EPHEMERES[el.v].nom.toLowerCase()}` })
      } else if (el.k === 'theme') {
        if (el.d >= themeD.current) { themeD.current = el.d; setTheme(el.v); memoriser(salon, { theme: el.v }) }
        affiches.push({ ...el, k: 'note', t: `${el.moi ? 'Vous avez' : 'L’autre a'} choisi le thème ${THEMES[el.v].nom}` })
      } else {
        affiches.push(premierChargement.current ? el : { ...el, anim: true })
      }
    }
    if (affiches.length) {
      setMessages((l) => {
        const vus = new Set(l.map((x) => x.ct))
        return [...l, ...affiches.filter((x) => !vus.has(x.ct))]
      })
    }
  }

  useEffect(() => {
    let arret = false
    let minuterie = null
    let enCours = false
    let encore = false
    let ws = null
    let tempsReel = false
    let dejaConnecte = false
    let relance = null

    const lire = async (liste) => {
      const sortie = []
      for (const m of liste) {
        const el = versElement(await dechiffrer(cle.current, m), {
          id: m.iv, moi: !!m.moi, d: Number(m.d), ct: m.ct,
          ...(m.fin && { fin: Number(m.fin) }), ...(m.apresVu && { apresVu: true }),
        })
        if (el) sortie.push(el)
      }
      return sortie
    }

    // Temps réel (Render) : le serveur prévient, vérification toutes les 30 s.
    // Sinon (Vercel) : toutes les 3 s, et rien quand l'onglet est caché.
    const planifier = () => {
      clearTimeout(minuterie)
      if (arret || document.hidden) return
      minuterie = setTimeout(relever, tempsReel ? 30000 : 3000)
    }

    const relever = async () => {
      if (arret) return
      if (enCours) { encore = true; return }
      enCours = true
      try {
        const [statut, r] = await api('lire', { depuis: depuis.current })
        if (fin(statut)) { arret = true; return }
        if (statut !== 200) throw new Error()
        const nouveaux = await lire(r.messages || [])
        if (nouveaux.length) {
          depuis.current = Math.max(depuis.current, ...nouveaux.map((m) => m.d))
          integrer(nouveaux)
        }
        premierChargement.current = false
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
        if (m.type === 'efface') { arret = true; oublierTout(salon.salon); setMessages([]); setEtat('efface') }
      }
      ws.onclose = () => {
        const etaitTempsReel = tempsReel
        tempsReel = false
        if (arret) return
        if (etaitTempsReel) relever()
        if (dejaConnecte) relance = setTimeout(connecter, 5000)
      }
    }

    const surVisibilite = () => { if (!document.hidden) relever(); else clearTimeout(minuterie) }

    ;(async () => {
      cle.current = await importerCle(salon.cle)
      try {
        const [statut] = await api('entrer')
        if (fin(statut)) return
        memoriser(salon)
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

  // Défile seulement la zone des messages
  const enBas = () => { if (fil.current) fil.current.scrollTop = fil.current.scrollHeight }
  const nbAvant = useRef(0)
  useEffect(() => {
    const nouveaux = messages.slice(nbAvant.current)
    nbAvant.current = messages.length
    const dernier = messages[messages.length - 1]
    if (presDuBas.current || dernier?.moi) { enBas(); setNonLus(0) }
    else setNonLus((n) => n + nouveaux.filter((x) => !x.moi && x.k !== 'note').length)
  }, [messages])
  const surDefilement = () => {
    const f = fil.current
    if (!f) return
    presDuBas.current = f.scrollHeight - f.scrollTop - f.clientHeight < 120
    setLoinDuBas(!presDuBas.current)
    if (presDuBas.current && nonLus) setNonLus(0)
  }
  const allerEnBas = () => { fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' }); setNonLus(0) }

  // Mobile : la conversation prend exactement la zone visible, clavier ouvert ou fermé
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

  // Éphémères « après avoir été vu » : on prévient le serveur quand l'app est ouverte et visible
  useEffect(() => {
    const signaler = () => {
      if (document.hidden || etat !== 'ok') return
      const aVoir = messages.filter((m) => !m.moi && m.apresVu && !vusSignales.current.has(m.id))
      const evts = evenementsAVoir.current.filter((id) => !vusSignales.current.has(id))
      evenementsAVoir.current = []
      if (!aVoir.length && !evts.length) return
      const ids = [...aVoir.map((m) => m.id), ...evts]
      ids.forEach((id) => vusSignales.current.add(id))
      api('vu', { ids, medias: aVoir.filter((m) => m.m).map((m) => m.m) }).catch(() => {
        ids.forEach((id) => vusSignales.current.delete(id))
      })
    }
    signaler()
    document.addEventListener('visibilitychange', signaler)
    return () => document.removeEventListener('visibilitychange', signaler)
  }, [messages, etat, vuTic])

  // Les messages à durée fixe disparaissent de l'écran à l'heure dite
  const [, setTic] = useState(0)
  useEffect(() => {
    const t = setInterval(() => {
      setTic((x) => x + 1) // rafraîchit le temps restant affiché
      setMessages((l) => (l.some((m) => m.fin && m.fin <= Date.now()) ? l.filter((m) => !(m.fin && m.fin <= Date.now())) : l))
    }, 30000)
    return () => clearInterval(t)
  }, [])

  // Un média supprimé par son auteur est aussi retiré du cache de l'appareil
  useEffect(() => {
    Object.keys(supprimes).forEach((id) => { const m = messages.find((x) => x.id === id); if (m?.m) oublierMedia(m.m) })
  }, [supprimes])

  const choisirEphem = async (v) => {
    setFeuille(null)
    if (v === ephem) return
    try { await publier({ k: 'ephem', v }) } catch { setInfo('Réglage non changé, réessayez.') }
  }

  // ---------- Envois ----------
  const KINDS_EPHEMERES = ['photo', 'vocal', undefined] // texte = pas de k
  // lie = message auquel ce contenu se rapporte (réaction, modification, réponse) :
  // s'il est éphémère, ce contenu disparaît avec lui (rien ne reste dans la base)
  const publier = async (contenu, lie = null) => {
    const paquet = await chiffrer(cle.current, contenu)
    let eph = ephem !== 'off' && KINDS_EPHEMERES.includes(contenu.k) ? ephem : undefined
    let finLiee
    if (lie?.fin) finLiee = eph && eph !== 'vu' ? Math.min(lie.fin, Date.now() + Number(eph) * 1000) : lie.fin
    else if (lie?.apresVu) eph = 'vu'
    const [statut, r] = await api('envoyer', { ...paquet, ...(eph && { eph }), ...(finLiee && { fin: finLiee }) })
    if (fin(statut)) return false
    if (statut !== 200) throw new Error()
    const el = versElement(contenu, { id: paquet.iv, moi: true, d: r.d, ct: paquet.ct, ...(r.fin && { fin: r.fin }), ...(r.apresVu && { apresVu: true }) })
    if (el) integrer([el])
    return true
  }

  const envoyer = async (e) => {
    e.preventDefault()
    const t = texte.trim()
    if (!t || etat !== 'ok' || envoi) return
    setEnvoi(true)
    try {
      const contenu = edition ? { k: 'modif', r: edition.id, t }
        : reponse ? { t, rep: { r: reponse.id, a: reponse.fin || reponse.apresVu ? 'Message éphémère' : apercuDe(reponse) } } : { t }
      if (await publier(contenu, edition || reponse)) { setTexte(''); setReponse(null); setEdition(null); setInfo('') }
    } catch {
      setInfo('Message non envoyé, vérifiez la connexion et réessayez.')
    } finally {
      setEnvoi(false)
    }
  }

  const envoyerMedia = async (blob, contenu) => {
    setEnvoi(true)
    setInfo(contenu.k === 'photo' ? 'Envoi de la photo…' : 'Envoi du vocal…')
    try {
      const chiffre = await chiffrerOctets(cle.current, await blob.arrayBuffer())
      const [statut, r] = await api('deposer', { ...chiffre, ...(ephem !== 'off' && { eph: ephem }) })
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

  // Photos : on choisit (une ou plusieurs), on voit l'aperçu, miroir possible, puis envoi
  const MAX_PHOTOS = 10
  const surPhoto = (e) => {
    const fichiers = [...(e.target.files || [])].slice(0, MAX_PHOTOS)
    e.target.value = ''
    if (!fichiers.length) return
    setApercu({ liste: fichiers.map((fichier) => ({ fichier, url: URL.createObjectURL(fichier), miroir: false })), i: 0 })
  }
  const fermerApercu = () => { apercu?.liste.forEach((p) => URL.revokeObjectURL(p.url)); setApercu(null) }
  const basculerMiroir = () => setApercu((a) => ({ ...a, liste: a.liste.map((p, j) => (j === a.i ? { ...p, miroir: !p.miroir } : p)) }))
  const retirerDeApercu = (j) => {
    URL.revokeObjectURL(apercu.liste[j].url)
    const liste = apercu.liste.filter((_, k) => k !== j)
    setApercu(liste.length ? { liste, i: Math.min(apercu.i, liste.length - 1) } : null)
  }
  const envoyerPhotos = async () => {
    const liste = apercu.liste
    setApercu(null)
    for (const [j, p] of liste.entries()) {
      try {
        if (liste.length > 1) setInfo(`Envoi des photos (${j + 1}/${liste.length})…`)
        const { blob, w, h } = await preparerPhoto(p.fichier, p.miroir)
        await envoyerMedia(blob, { k: 'photo', w, h })
      } catch {
        setInfo('Impossible de lire une des photos.')
      } finally {
        URL.revokeObjectURL(p.url)
      }
    }
  }

  const vocal = useEnregistreur(({ blob, mime, s }) => envoyerMedia(blob, { k: 'vocal', mime, s }))
  const lancerVocal = async () => {
    setInfo('')
    try { await vocal.demarrer() } catch (err) {
      setInfo(err?.name === 'NotAllowedError' ? 'Autorisez le micro pour envoyer un vocal.' : (err?.message || 'Micro indisponible.'))
    }
  }

  const reagir = async (m, e) => {
    setMenu(null)
    const actuelle = reacs[m.id]?.moi
    try { await publier({ k: 'reac', r: m.id, e: actuelle === e ? '' : e }, m) } catch { setInfo('Réaction non envoyée.') }
  }

  const repondre = (m) => { setMenu(null); setEdition(null); setReponse(m); setTimeout(() => saisie.current?.focus(), 50) }
  const modifier = (m) => { setMenu(null); setReponse(null); setEdition(m); setTexte(modifs[m.id]?.t ?? m.t); setTimeout(() => saisie.current?.focus(), 50) }
  const annulerEdition = () => { setEdition(null); setTexte('') }
  const supprimerMessage = async (m) => {
    setMenu(null)
    try {
      if (m.k === 'photo' || m.k === 'vocal') { await api('retirer', { id: m.m }); oublierMedia(m.m) }
      await publier({ k: 'suppr', r: m.id }, m)
    } catch { setInfo('Message non supprimé, réessayez.') }
  }

  const copierTexte = async (t, quoi) => {
    try { await navigator.clipboard.writeText(t); setCopie(quoi) } catch { setCopie('') }
    setTimeout(() => setCopie(''), 1800)
  }

  const choisirTheme = async (v) => {
    setFeuille(null)
    if (v === theme) return
    try { await publier({ k: 'theme', v }) } catch { setInfo('Thème non changé, réessayez.') }
  }

  const supprimer = async () => {
    setFeuille(null)
    try { await api('effacer') } catch { /* le serveur l'effacera de toute façon */ }
    oublierTout(salon.salon)
    setMessages([])
    setEtat('efface')
  }

  const allerA = (id) => {
    const el = fil.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.add('surligne')
    setTimeout(() => el.classList.remove('surligne'), 1200)
  }

  // ---------- Appui long (menu) et glisser vers la droite (répondre, comme sur Snap) ----------
  const appui = useRef(null)
  const SEUIL_GLISSE = 64
  const debutAppui = (m) => (e) => {
    if (e.button && e.button !== 0) return
    const ligne = e.currentTarget.parentElement
    appui.current = {
      m, ligne, x: e.clientX, y: e.clientY, long: false, glisse: false, dx: 0,
      minuteur: setTimeout(() => { if (!appui.current || appui.current.glisse) return; appui.current.long = true; navigator.vibrate?.(12); setMenu(m) }, 420),
    }
  }
  const bougeAppui = (e) => {
    const a = appui.current
    if (!a || a.long) return
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    if (!a.glisse) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(a.minuteur); appui.current = null; return } // défilement
      if (dx > 10 && dx > Math.abs(dy)) {
        a.glisse = true
        clearTimeout(a.minuteur)
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* rien */ }
        a.ligne.classList.add('glisse')
      } else return
    }
    a.dx = Math.max(0, Math.min(dx, 90))
    const icone = a.ligne.querySelector('.glisse-icone')
    a.ligne.style.transform = `translateX(${a.dx}px)`
    if (icone) icone.style.opacity = String(Math.min(1, a.dx / SEUIL_GLISSE))
    if (a.dx >= SEUIL_GLISSE && !a.vibre) { a.vibre = true; navigator.vibrate?.(10) }
  }
  const finAppui = () => {
    const a = appui.current
    if (!a) return
    clearTimeout(a.minuteur)
    if (a.glisse) {
      a.ligne.classList.remove('glisse')
      a.ligne.style.transform = ''
      const icone = a.ligne.querySelector('.glisse-icone')
      if (icone) icone.style.opacity = ''
      if (a.dx >= SEUIL_GLISSE) repondre(a.m)
      a.bloquerClic = true
    }
  }
  const bloquerSiLong = (e) => {
    if (appui.current?.long || appui.current?.bloquerClic) { e.preventDefault(); e.stopPropagation(); appui.current = null }
  }

  // ---------- Écrans de fin ----------
  if (etat === 'plein' || etat === 'efface') {
    return (
      <main className="page accueil" data-theme={theme}>
        <h1 className="logo">Zara</h1>
        <p className="alerte">{etat === 'plein' ? 'Accès refusé : cette conversation appartient déjà à 2 appareils. Dans l’app installée, ouvre-la avec ton lien perso.' : 'Conversation supprimée.'}</p>
        <button type="button" className="btn principal grand" onClick={onQuitter}>Retour à l’accueil</button>
      </main>
    )
  }

  const statut = etat === 'ok' ? (autre ? 'En ligne' : 'Hors ligne') : etat === 'coupe' ? 'Reconnexion…' : 'Connexion…'

  // ---------- Affichage ----------
  return (
    <main className="chat" ref={ecran} data-theme={theme}>
      <header className="barre">
        <button type="button" className="icone-btn" onClick={onQuitter} aria-label="Retour à l’accueil"><IconeRetour /></button>
        <div className="titre">
          <strong>Zara</strong>
          <span className={'statut ' + (etat === 'ok' && autre ? 'en-ligne' : '')}><i aria-hidden="true" />{statut}</span>
        </div>
        <button type="button" className={'icone-btn ' + (ephem !== 'off' ? 'actif' : '')} onClick={() => setFeuille('ephem')} aria-label="Messages éphémères"><IconeMinuteur /></button>
        <button type="button" className="icone-btn" onClick={() => setFeuille('theme')} aria-label="Changer de thème"><IconePalette /></button>
        <button type="button" className="icone-btn" onClick={() => setFeuille('lien')} aria-label="Liens de la conversation"><IconeLien /></button>
        <button type="button" className="icone-btn" onClick={() => setFeuille('supprimer')} aria-label="Supprimer la conversation"><IconeCorbeille /></button>
      </header>

      <section className="fil" aria-live="polite" ref={fil} onScroll={surDefilement}>
        {messages.length === 0 && etat === 'ok' && (
          <div className="vide">
            <p>Aucun message pour l’instant.</p>
            <button type="button" className="btn principal" onClick={() => setFeuille('lien')}>Inviter l’autre personne</button>
            <small>Tout s’efface après {duree} jours sans activité.</small>
          </div>
        )}
        {messages.map((m, i) => {
          const prec = messages[i - 1], suiv = messages[i + 1]
          const separateur = !prec || !memeJour(prec.d, m.d)
          const date = separateur && <p key={'j' + m.ct} className="separateur-jour">{libelleJour(m.d)}</p>
          if (m.k === 'note') return [date, <p key={m.ct} className="note-systeme">{m.t}</p>]
          // Bulles groupées : même auteur, même jour, moins de 5 min d'écart
          const groupeAvec = (x) => x && x.k !== 'note' && x.moi === m.moi && memeJour(x.d, m.d) && Math.abs(x.d - m.d) < 5 * 60 * 1000
          const avecPrec = !separateur && groupeAvec(prec)
          const avecSuiv = suiv && memeJour(suiv.d, m.d) && groupeAvec(suiv)
          const supprime = supprimes[m.id] && supprimes[m.id].moi === m.moi
          const modif = !supprime && modifs[m.id] && modifs[m.id].moi === m.moi ? modifs[m.id] : null
          const r = supprime ? {} : (reacs[m.id] || {})
          const lesReacs = [r.autre, r.moi].filter(Boolean)
          const cite = m.rep && messages.find((x) => x.id === m.rep.r)
          const classes = ['ligne-msg', m.moi ? 'moi' : 'autre', lesReacs.length && 'avec-reac', avecPrec && 'suite', avecSuiv && 'continue', m.anim && 'arrive'].filter(Boolean).join(' ')
          return [date, (
            <div key={m.ct} data-id={m.id} className={classes}>
              <span className="glisse-icone" aria-hidden="true"><IconeRepondre /></span>
              {supprime ? (
                <div className="bulle supprime"><p>{m.moi ? 'Vous avez supprimé ce message' : 'Message supprimé'}</p></div>
              ) : (
                <div className={'bulle ' + (m.k !== 'texte' ? 'media' : '')}
                  onPointerDown={debutAppui(m)} onPointerMove={bougeAppui} onPointerUp={finAppui} onPointerCancel={finAppui}
                  onClickCapture={bloquerSiLong} onContextMenu={(e) => { e.preventDefault(); setMenu(m) }}>
                  {m.rep && (
                    <button type="button" className="citation" onClick={() => allerA(m.rep.r)}>
                      <small>{cite ? (cite.moi ? 'Vous' : 'L’autre') : 'Réponse'}</small>
                      <span>{supprimes[m.rep.r] ? 'Message supprimé' : (modifs[m.rep.r]?.t?.slice(0, 90) ?? m.rep.a)}</span>
                    </button>
                  )}
                  {m.k === 'texte' && <p>{avecLiens(modif ? modif.t : m.t)}</p>}
                  {m.k === 'photo' && <Photo m={m} cle={cle} api={api} salon={salon.salon} ouvrir={setAgrandie} charge={() => presDuBas.current && enBas()} />}
                  {m.k === 'vocal' && <Vocal m={m} cle={cle} api={api} salon={salon.salon} />}
                  {(m.fin || m.apresVu) && <span className="ephem-marque"><IconeMinuteur />{m.fin ? restant(m.fin) : 'après lecture'}</span>}
                  {!avecSuiv ? <span className="heure">{modif && 'modifié · '}{heure(m.d)}</span> : modif && <span className="heure">modifié</span>}
                </div>
              )}
              {lesReacs.length > 0 && <span className="reacs" aria-label="Réactions">{lesReacs.join('')}</span>}
            </div>
          )]
        })}
      </section>

      {nonLus > 0 || loinDuBas ? (
        <button type="button" className={'vers-bas ' + (nonLus ? 'avec-compte' : '')} onClick={allerEnBas} aria-label="Revenir aux derniers messages">
          {nonLus > 0 && <b>{nonLus}</b>}
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9.5 12 15.5l6-6" /></svg>
        </button>
      ) : null}

      {info && <p className="info">{info}</p>}

      {edition && (
        <div className="bandeau-reponse">
          <IconeCrayon />
          <div><small>Modifier le message</small><span>{apercuDe(edition)}</span></div>
          <button type="button" className="icone-btn" onClick={annulerEdition} aria-label="Annuler la modification"><IconeFermer /></button>
        </div>
      )}

      {reponse && (
        <div className="bandeau-reponse">
          <IconeRepondre />
          <div><small>Réponse à {reponse.moi ? 'vous' : 'l’autre'}</small><span>{apercuDe(reponse)}</span></div>
          <button type="button" className="icone-btn" onClick={() => setReponse(null)} aria-label="Annuler la réponse"><IconeFermer /></button>
        </div>
      )}

      {vocal.enCours ? (
        <div className="saisie enregistrement">
          <button type="button" className="icone-btn" onClick={vocal.annuler} aria-label="Annuler le vocal"><IconeCorbeille /></button>
          <span className="rec-point" aria-hidden="true" />
          <span className="rec-temps">{minutes(vocal.secondes)} / {minutes(120)}</span>
          <button type="button" className="icone-btn envoyer" onClick={vocal.envoyer} aria-label="Envoyer le vocal"><IconeEnvoyer /></button>
        </div>
      ) : (
        <form className="saisie" onSubmit={envoyer}>
          <input ref={choixPhoto} type="file" accept="image/*" multiple className="cache" onChange={surPhoto} tabIndex={-1} />
          <button type="button" className="icone-btn" disabled={etat !== 'ok' || envoi} onClick={() => choixPhoto.current.click()} aria-label="Envoyer une photo">
            <IconeAppareil />
          </button>
          <label htmlFor="message" className="cache">Message</label>
          <textarea id="message" ref={saisie} rows={1} maxLength={MAX_TEXTE} value={texte} placeholder={etat === 'ok' ? 'Message…' : 'Connexion…'}
            disabled={etat !== 'ok'} onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyer(e) }} />
          {texte.trim() ? (
            <button type="submit" className="icone-btn envoyer" disabled={etat !== 'ok' || envoi} aria-label="Envoyer"><IconeEnvoyer /></button>
          ) : (
            <button type="button" className="icone-btn" disabled={etat !== 'ok' || envoi} onClick={lancerVocal} aria-label="Enregistrer un vocal"><IconeMicro /></button>
          )}
        </form>
      )}

      {/* Menu de l'appui long : réactions + actions */}
      {menu && (
        <div className="voile" onClick={() => setMenu(null)}>
          <div className="menu-msg" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Actions sur le message">
            <div className="reactions">
              {REACTIONS.map((e) => (
                <button key={e} type="button" className={reacs[menu.id]?.moi === e ? 'choisie' : ''} onClick={() => reagir(menu, e)} aria-label={'Réagir ' + e}>{e}</button>
              ))}
            </div>
            <div className="apercu-msg">{menu.k === 'texte' ? (modifs[menu.id]?.t ?? menu.t) : apercuDe(menu)}</div>
            <div className="actions-msg">
              <button type="button" onClick={() => repondre(menu)}><IconeRepondre /> Répondre</button>
              {menu.k === 'texte' && <button type="button" onClick={() => { copierTexte(modifs[menu.id]?.t ?? menu.t, 'texte'); setMenu(null) }}><IconeCopier /> Copier</button>}
              {menu.moi && menu.k === 'texte' && <button type="button" onClick={() => modifier(menu)}><IconeCrayon /> Modifier</button>}
              {menu.moi && <button type="button" className="rouge" onClick={() => supprimerMessage(menu)}><IconeCorbeille /> Supprimer pour nous deux</button>}
            </div>
          </div>
        </div>
      )}

      {/* Feuilles du bas : thème, liens, suppression */}
      {feuille && (
        <div className="voile" onClick={() => setFeuille(null)}>
          <div className="feuille" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="poignee" aria-hidden="true" />
            {feuille === 'theme' && (
              <>
                <h2>Thème de la conversation</h2>
                <p className="note">Il change aussi chez l’autre personne.</p>
                <div className="grille-themes">
                  {Object.entries(THEMES).map(([cleTheme, t]) => (
                    <button key={cleTheme} type="button" className={'tuile ' + (theme === cleTheme ? 'active' : '')} onClick={() => choisirTheme(cleTheme)}>
                      <span className={'tuile-fond ' + t.apercu}><i /><i /></span>
                      {t.nom}
                    </button>
                  ))}
                </div>
              </>
            )}
            {feuille === 'ephem' && (
              <>
                <h2>Messages éphémères</h2>
                <p className="note">S’applique aux messages, photos et vocaux envoyés <strong>après</strong> le choix, par vous deux. Ils sont vraiment effacés du serveur.</p>
                <div className="choix-ephem">
                  {ORDRE_EPHEMERES.map((v) => [v, EPHEMERES[v]]).map(([v, e]) => (
                    <button key={v} type="button" className={ephem === v ? 'active' : ''} onClick={() => choisirEphem(v)}>
                      <strong>{e.nom}</strong><small>{e.detail}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
            {feuille === 'lien' && (
              <>
                <h2>Inviter l’autre personne</h2>
                <p className="note">Envoie-lui ce lien par un moyen sûr. Seuls 2 appareils peuvent entrer.</p>
                <div className="ligne-lien">
                  <input readOnly value={lien} onFocus={(e) => e.target.select()} aria-label="Lien d’invitation" />
                  <button type="button" className="btn principal" onClick={() => copierTexte(lien, 'invitation')}>{copie === 'invitation' ? 'Copié' : 'Copier'}</button>
                </div>
                <h2>Ton lien perso</h2>
                <p className="note">Pour ouvrir cette conversation dans l’app installée sur l’écran d’accueil, sans compter comme un nouvel appareil. <strong>Ne l’envoie à personne.</strong></p>
                <div className="ligne-lien">
                  <input readOnly value={lienPerso} onFocus={(e) => e.target.select()} aria-label="Lien perso" />
                  <button type="button" className="btn" onClick={() => copierTexte(lienPerso, 'perso')}>{copie === 'perso' ? 'Copié' : 'Copier'}</button>
                </div>
              </>
            )}
            {feuille === 'supprimer' && (
              <>
                <h2>Supprimer la conversation ?</h2>
                <p className="note">Tous les messages, photos et vocaux seront effacés pour vous deux. C’est définitif.</p>
                <button type="button" className="btn danger-plein grand" onClick={supprimer}>Supprimer pour nous deux</button>
                <button type="button" className="btn grand" onClick={() => setFeuille(null)}>Annuler</button>
              </>
            )}
          </div>
        </div>
      )}

      {copie === 'texte' && <p className="toast">Copié</p>}

      {apercu && (
        <div className="apercu-photos" role="dialog" aria-label="Aperçu avant envoi">
          <div className="apercu-haut">
            <button type="button" className="icone-btn" onClick={fermerApercu} aria-label="Annuler"><IconeFermer /></button>
            <span>{apercu.liste.length > 1 ? `${apercu.i + 1} / ${apercu.liste.length}` : 'Aperçu'}</span>
            <button type="button" className={'btn ' + (apercu.liste[apercu.i].miroir ? 'principal' : '')} onClick={basculerMiroir}>
              <IconeMiroir /> Miroir
            </button>
          </div>
          <div className="apercu-image">
            <img src={apercu.liste[apercu.i].url} alt="Photo à envoyer" className={apercu.liste[apercu.i].miroir ? 'retournee' : ''} />
          </div>
          {apercu.liste.length > 1 && (
            <div className="apercu-vignettes">
              {apercu.liste.map((p, j) => (
                <div key={p.url} className={'vignette ' + (j === apercu.i ? 'active' : '')}>
                  <button type="button" onClick={() => setApercu((a) => ({ ...a, i: j }))} aria-label={'Photo ' + (j + 1)}>
                    <img src={p.url} alt="" className={p.miroir ? 'retournee' : ''} />
                  </button>
                  <button type="button" className="vignette-retirer" onClick={() => retirerDeApercu(j)} aria-label={'Retirer la photo ' + (j + 1)}><IconeFermer /></button>
                </div>
              ))}
            </div>
          )}
          <button type="button" className="btn principal grand" onClick={envoyerPhotos}>
            Envoyer {apercu.liste.length > 1 ? `${apercu.liste.length} photos` : 'la photo'}
          </button>
        </div>
      )}

      {agrandie && <Visionneuse photo={agrandie} onFermer={() => setAgrandie(null)} />}
    </main>
  )
}
