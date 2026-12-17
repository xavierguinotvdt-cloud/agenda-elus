'use strict';
/**
 * Agenda des élus – Ville de Tonnerre et CCLTB (Le Tonnerrois en Bourgogne)
 * Les élus (adjoints, délégués) déclarent leurs disponibilités ; le cabinet cale les rendez-vous ;
 * chaque rendez-vous part par courriel sous forme d'invitation d'agenda (Outlook, Google, Apple).
 */
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { db, newId } = require('./lib/db');
const D = require('./lib/dates');
const A = require('./lib/agenda');
const ICS = require('./lib/ics');
const C = require('./lib/courriels');
const mail = require('./lib/mail');
const { seed, migrer } = require('./lib/seed');
const E = require('./lib/espaces');

const PROD = process.env.NODE_ENV === 'production';
const APP_URL = () => (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ORGANISATEUR = (espace) => {
  const f = E.de(espace).from();
  const email = espace === 'ccltb' ? (process.env.MAIL_ORGANISATEUR_CCLTB || f.email) : (process.env.MAIL_ORGANISATEUR || f.email);
  return { nom: f.name, email };
};
const ROLES = { elu: 'Élu', secretariat: 'Secrétariat', admin: 'Administrateur' };
const CABINET = ['secretariat', 'admin'];
const AGENDAS = ['outlook', 'google', 'apple', 'autre'];
const PIECE_MAX = 700 * 1024;

let SECRET = process.env.SESSION_SECRET || '';

/* ---------------- Outils ---------------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

const Layer = require('express/lib/router/layer');
Layer.prototype.handle_request = function handle(req, res, next) { // erreurs async → gestionnaire d'erreurs
  const fn = this.handle;
  if (fn.length > 3) return next();
  try { const o = fn(req, res, next); if (o && typeof o.catch === 'function') o.catch(next); } catch (e) { next(e); }
};

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const clean = (v, n = 200) => String(v == null ? '' : v).trim().slice(0, n);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '');
const nomComplet = (u) => `${u.prenom || ''} ${u.nom || ''}`.trim();
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const fonctionsDe = (u, espaces) => {
  const m = E.mandats(u);
  const ids = (espaces || E.IDS).filter((k) => m[k]);
  if (u.role !== 'elu') return u.fonction || '';
  return ids.map((k) => (ids.length > 1 ? `${E.de(k).court} : ` : '') + (m[k].fonction || '')).join(' · ');
};
function publicUser(u) {
  return { id: u.id, civilite: u.civilite, prenom: u.prenom, nom: u.nom, email: u.email, fonction: fonctionsDe(u), rattachement: u.rattachement || '',
    mandats: E.mandats(u), espace: u.role === 'secretariat' ? (u.espace || 'ville') : null, espaces: E.espacesDe(u), alias: u.alias || [],
    role: u.role, roleLabel: ROLES[u.role], actif: u.actif !== false, agenda: u.agenda, emailInvit: u.emailInvit || u.email,
    rappelVeille: u.rappelVeille !== false, abonnement: etatAbonnement(u), creneaux: u.creneaux || {}, majDispos: u.majDispos || null, ordre: u.ordre ?? 999 };
}

/** État de l'abonnement d'agenda, sans l'adresse secrète (qui n'est montrée qu'à l'élu lui-même). */
function etatAbonnement(u) {
  const a = u.abonnement || {};
  return { abonne: !!a.dernierAcces, dernierAcces: a.dernierAcces || null, client: a.client || '' };
}

/* ---------------- Session (cookie signé, sans dépendance) ---------------- */
const COOKIE = 'ae_session';
function ouvrirSession(res, user) {
  const pay = Buffer.from(JSON.stringify({ uid: user.id, v: user.sessionVersion || 0, exp: Date.now() + 12 * 3600 * 1000 })).toString('base64url');
  res.setHeader('Set-Cookie', `${COOKIE}=${pay}.${sign(pay)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 3600}${PROD ? '; Secure' : ''}`);
}
const fermerSession = (res) => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
async function userDe(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [pay, sig] = m[1].split('.');
  if (!pay || !sig || !safeEq(sign(pay), sig)) return null;
  let p; try { p = JSON.parse(Buffer.from(pay, 'base64url').toString()); } catch { return null; }
  if (!p.exp || p.exp < Date.now()) return null;
  const u = await db.get('users', p.uid);
  if (!u || u.actif === false || (u.sessionVersion || 0) !== (p.v || 0)) return null;
  return u;
}
const auth = (roles) => async (req, res, next) => {
  const u = await userDe(req);
  if (!u) return res.status(401).json({ error: 'Session expirée : reconnectez-vous.' });
  if (roles && !roles.includes(u.role)) return res.status(403).json({ error: 'Accès refusé.' });
  req.user = u;
  next();
};

/* ---------------- Portail Tonnerre (connexion unique) ---------------- */
// Le portail ouvre ou ferme l'accès ; le rôle (élu, secrétariat, administrateur) se règle ici.
const DEPUIS_PORTAIL = { 'Élu': 'elu', 'Secrétariat': 'secretariat', 'Administrateur': 'admin' };
async function parEmails(emails) {
  const users = await db.all('users');
  return users.find((u) => [u.email, u.emailInvit, ...(u.alias || [])].some((a) => a && emails.includes(String(a).toLowerCase()))) || null;
}
const portail = require('./lib/portail-connecteur')({
  findUser: async (emails) => { const u = await parEmails(emails); return u && u.actif !== false ? u : null; },
  createUser: async (c) => {
    const existant = await parEmails((c.emails && c.emails.length ? c.emails : [c.email]).map((e) => String(e).toLowerCase()));
    if (existant) { // compte désactivé : rouvert seulement s'il avait été fermé par le portail, jamais en double
      if (!existant.desactiveParPortail) return null;
      return db.set('users', existant.id, { ...existant, actif: true, desactiveParPortail: false });
    }
    const [prenom, ...reste] = String(c.name || c.email).split(' ');
    const id = newId();
    return db.set('users', id, { civilite: '', prenom, nom: reste.join(' '), email: c.email, emailInvit: c.email, fonction: c.fonction || '',
      role: DEPUIS_PORTAIL[c.role] || 'elu', actif: true, agenda: null, rappelVeille: true, creneaux: {}, ordre: 900, createdAt: new Date().toISOString(), creePar: 'Portail Tonnerre' });
  },
  login: async (req, res, u) => { ouvrirSession(res, u); },
  logout: async (req, res) => { fermerSession(res); },
  listUsers: async () => (await db.all('users')).filter((u) => u.actif !== false),
  toAccount: (u) => ({ email: u.email, name: nomComplet(u), role: ROLES[u.role], active: u.actif !== false, fonction: u.fonction || '',
    category: u.role === 'elu' ? 'Élus' : 'Cabinet', espaces: E.espacesDe(u) }),
  setRole: async ({ email, emails, name, role }) => {
    const u = await parEmails([email, ...emails]);
    if (!u) {
      if (!role) return;
      const [prenom, ...reste] = String(name || email).split(' ');
      await db.set('users', newId(), { civilite: '', prenom, nom: reste.join(' '), email, emailInvit: email, role: DEPUIS_PORTAIL[role] || 'elu',
        actif: true, agenda: null, rappelVeille: true, creneaux: {}, ordre: 900, createdAt: new Date().toISOString(), creePar: 'Portail Tonnerre' });
      return;
    }
    if (!role && u.actif !== false) await db.set('users', u.id, { ...u, actif: false, desactiveParPortail: true, sessionVersion: (u.sessionVersion || 0) + 1 });
    if (role && u.actif === false && u.desactiveParPortail) await db.set('users', u.id, { ...u, actif: true, desactiveParPortail: false });
  }
});
app.use(portail.middleware);

app.use(express.json({ limit: '2mb' }));

/* ---------------- Connexion par lien envoyé par courriel ---------------- */
app.post('/api/lien', async (req, res) => {
  const email = clean(req.body.email, 160).toLowerCase();
  const u = (await db.all('users')).find((x) => (x.email === email || (x.alias || []).includes(email)) && x.actif !== false);
  if (u) {
    const raw = crypto.randomBytes(32).toString('base64url');
    await db.set('tokens', crypto.createHash('sha256').update(raw).digest('hex'), { userId: u.id, exp: Date.now() + 30 * 60000 });
    const m = C.lienConnexion(u, `${APP_URL()}/auth?t=${raw}`, E.espacesDe(u)[0]);
    try { await mail.send({ to: email, from: E.de(E.espacesDe(u)[0]).from(), ...m }); } catch (e) { console.error(e.message); }
  }
  res.json({ ok: true, message: 'Si cette adresse est connue, un lien de connexion vient d’être envoyé.' });
});

app.get('/auth', async (req, res) => {
  const h = crypto.createHash('sha256').update(String(req.query.t || '')).digest('hex');
  const t = await db.get('tokens', h);
  if (t) await db.del('tokens', h);
  const u = t && t.exp > Date.now() ? await db.get('users', t.userId) : null;
  if (!u || u.actif === false) return res.redirect('/?erreur=lien');
  ouvrirSession(res, u);
  res.redirect('/');
});

app.post('/api/deconnexion', (req, res) => { fermerSession(res); res.json({ ok: true }); });

/* ---------------- L'élu : profil, réglage, disponibilités ---------------- */
app.get('/api/moi', auth(), async (req, res) => {
  res.json({ user: publicUser(req.user), plages: D.PLAGES, jours: D.JOURS_COURTS, aujourdhui: D.todayParis(), portail: process.env.PORTAIL_URL || '', espaces: E.publics() });
});

app.put('/api/moi/reglage', auth(), async (req, res) => {
  const b = req.body;
  if (!AGENDAS.includes(b.agenda)) throw fail(400, 'Choisissez votre agenda.');
  const emailInvit = clean(b.emailInvit, 160).toLowerCase();
  if (!isEmail(emailInvit)) throw fail(400, 'Adresse de réception invalide.');
  const u = await db.set('users', req.user.id, { ...req.user, agenda: b.agenda, emailInvit, rappelVeille: !!b.rappelVeille, reglageLe: new Date().toISOString() });
  res.json({ user: publicUser(u) });
});

app.put('/api/moi/creneaux', auth(['elu']), async (req, res) => {
  const creneaux = {};
  for (const [k, v] of Object.entries(req.body.creneaux || {})) {
    if (v && /^[0-6]-(matin|apresmidi|soiree)$/.test(k)) creneaux[k] = true;
  }
  const u = await db.set('users', req.user.id, { ...req.user, creneaux, majDispos: new Date().toISOString() });
  res.json({ user: publicUser(u) });
});

const mesListes = (col) => async (req, res) => {
  const all = (await db.all(col)).filter((x) => x.userId === req.user.id);
  res.json({ items: all.filter((x) => (x.au || x.date) >= D.todayParis()).sort((a, b) => (a.date || a.du).localeCompare(b.date || b.du)) });
};
app.get('/api/moi/ponctuelles', auth(['elu']), mesListes('ponctuelles'));
app.get('/api/moi/absences', auth(['elu']), mesListes('absences'));

app.post('/api/moi/ponctuelles', auth(['elu']), async (req, res) => {
  const { date, debut, fin } = req.body;
  if (!D.isDay(date) || !D.isTime(debut) || !D.isTime(fin) || fin <= debut) throw fail(400, 'Indiquez un jour et des heures valides (début avant fin).');
  if (date < D.todayParis()) throw fail(400, 'Ce jour est déjà passé.');
  const id = newId();
  await db.set('ponctuelles', id, { userId: req.user.id, date, debut, fin });
  await db.set('users', req.user.id, { ...req.user, majDispos: new Date().toISOString() });
  res.json({ ok: true });
});
app.post('/api/moi/absences', auth(['elu']), async (req, res) => {
  const { du, au } = req.body;
  if (!D.isDay(du) || !D.isDay(au) || au < du) throw fail(400, 'Indiquez des dates valides (« du » avant « au »).');
  await db.set('absences', newId(), { userId: req.user.id, du, au, motif: clean(req.body.motif, 120) });
  await db.set('users', req.user.id, { ...req.user, majDispos: new Date().toISOString() });
  res.json({ ok: true });
});
for (const col of ['ponctuelles', 'absences']) {
  app.delete(`/api/moi/${col}/:id`, auth(['elu']), async (req, res) => {
    const x = await db.get(col, req.params.id);
    if (!x || x.userId !== req.user.id) throw fail(404, 'Introuvable.');
    await db.del(col, x.id);
    res.json({ ok: true });
  });
}

/* ---------------- Rendez-vous : outils ---------------- */
async function contexte() {
  const [users, ponctuelles, absences, rdvs] = await Promise.all([db.all('users'), db.all('ponctuelles'), db.all('absences'), db.all('rdvs')]);
  return { users, ponctuelles, absences, rdvs };
}
/** Élus actifs ayant un mandat dans l'une des collectivités, dans l'ordre (Ville puis CCLTB, chacune selon son rang). */
function elusActifs(users, espaces = E.IDS) {
  const rang = (u) => { for (const [i, k] of espaces.entries()) { const m = E.mandats(u)[k]; if (m) return i * 1000 + (m.ordre ?? 999); } return 99999; };
  return users.filter((u) => u.role === 'elu' && u.actif !== false && espaces.some((k) => E.mandats(u)[k]))
    .sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, 'fr'));
}
const espaceDe = (r) => (r.espace && E.ESPACES[r.espace] ? r.espace : 'ville');
const peutVoir = (user, r) => E.espacesDe(user).includes(espaceDe(r));
const libelleConflit = (user) => (r) => (peutVoir(user, r) ? r.objet : `occupé – ${E.de(espaceDe(r)).court}`);
/** Collectivités demandées (?espace=ville|ccltb|tous), limitées à celles de la personne. */
function espacesDemandes(user, q) {
  const miens = E.espacesDe(user);
  return miens.includes(q) ? [q] : miens;
}

function enrichir(r) {
  const lieu = A.lieuTexte(r);
  const desc = [r.interlocuteurs ? `Avec : ${r.interlocuteurs}` : '', r.note || '', `Rendez-vous calé par ${E.de(espaceDe(r)).cabinet.replace(/^Le /, 'le ')} – ${E.de(espaceDe(r)).nom}.`].filter(Boolean).join('\n\n');
  return { ...r, espace: espaceDe(r), lieuTexte: lieu, description: desc };
}
const icsSig = (rdvId, userId) => sign(`ics:${rdvId}:${userId}`);
const icsUrl = (rdvId, userId) => `${APP_URL()}/ics/${rdvId}/${userId}/${icsSig(rdvId, userId)}`;

/** Envoie l'invitation (ou l'annulation) d'un rendez-vous à un élu. */
async function envoyer(r, elu, etat) {
  const e = enrichir(r);
  const destinataire = { nom: nomComplet(elu), email: elu.emailInvit || elu.email };
  const method = etat === 'annule' ? 'CANCEL' : 'REQUEST';
  const content = ICS.invitation(e, destinataire, ORGANISATEUR(e.espace), method);
  const piece = r.pieceId && etat !== 'annule' ? await db.get('pieces', r.pieceId) : null;
  const m = C.rdv(etat, e, { civilite: elu.civilite, nom: elu.civilite ? elu.nom : nomComplet(elu), agenda: elu.agenda || 'autre' }, icsUrl(r.id, elu.id), piece && piece.name);
  try {
    const out = await mail.send({ to: destinataire.email, from: E.de(e.espace).from(), ...m, ics: { method, content }, pieces: piece ? [piece] : [] });
    return { userId: elu.id, nom: nomComplet(elu), ok: true, envoye: out.sent };
  } catch (err) {
    console.error('[envoi]', err.message);
    return { userId: elu.id, nom: nomComplet(elu), ok: false, erreur: err.message };
  }
}

function lireRdv(b, user, users) {
  const espace = E.IDS.includes(b.espace) ? b.espace : 'ville';
  if (!E.espacesDe(user).includes(espace)) throw fail(403, 'Vous ne pouvez pas caler de rendez-vous pour cette collectivité.');
  const objet = clean(b.objet, 160);
  const eluIds = [...new Set((b.eluIds || []).map(String))];
  if (!objet) throw fail(400, 'L’objet est obligatoire.');
  if (!eluIds.length) throw fail(400, 'Choisissez au moins un élu.');
  if (!D.isDay(b.date) || !D.isTime(b.heure)) throw fail(400, 'Date ou heure invalide.');
  const duree = Number(b.duree);
  if (!(duree >= 15 && duree <= 720)) throw fail(400, 'Durée invalide.');
  for (const id of eluIds) {
    const u = users.find((x) => x.id === id);
    if (!u || u.role !== 'elu') throw fail(400, 'Élu introuvable.');
    if (!E.mandats(u)[espace]) throw fail(400, `${nomComplet(u)} n’a pas de mandat ${E.de(espace).court}.`);
  }
  const lieux = Object.keys(E.de(espace).lieux);
  if (b.lieu !== 'autre' && !lieux.includes(b.lieu)) throw fail(400, 'Choisissez un lieu.');
  const lieu = b.lieu;
  if (lieu === 'autre' && !clean(b.lieuAutre)) throw fail(400, 'Précisez le lieu.');
  return { espace, objet, eluIds, debut: `${b.date}T${b.heure}`, duree, lieu, lieuAutre: lieu === 'autre' ? clean(b.lieuAutre, 160) : '',
    interlocuteurs: clean(b.interlocuteurs, 300), note: clean(b.note, 2000) };
}

async function enregistrerPiece(p) {
  if (!p || !p.base64) return null;
  const size = Math.floor(String(p.base64).length * 3 / 4);
  if (size > PIECE_MAX) throw fail(400, 'Pièce jointe trop lourde (700 Ko au maximum).');
  const id = newId();
  await db.set('pieces', id, { name: clean(p.name, 120) || 'piece-jointe', type: clean(p.type, 80) || 'application/octet-stream', base64: String(p.base64) });
  return id;
}

/* ---------------- Cabinet : planning, créneaux, rendez-vous ---------------- */
app.get('/api/planning', auth(CABINET), async (req, res) => {
  const lundi = D.mondayOf(D.isDay(req.query.semaine) ? req.query.semaine : D.todayParis());
  const espaces = espacesDemandes(req.user, req.query.espace);
  const { users, ponctuelles, absences, rdvs } = await contexte();
  const jours = [...Array(7)].map((_, i) => D.addDays(lundi, i));
  const elus = elusActifs(users, espaces).map((u) => ({
    id: u.id, nom: nomComplet(u), fonction: fonctionsDe(u, espaces), agenda: u.agenda, espaces: Object.keys(E.mandats(u)),
    jours: jours.map((date) => ({
      date,
      absent: A.estAbsent(absences, u.id, date),
      dispos: A.dispos(u, ponctuelles, date).map(([s, e]) => ({ debut: D.fromMin(s), fin: D.fromMin(e) })),
      rdvs: rdvs.filter((r) => r.statut !== 'annule' && r.eluIds.includes(u.id) && r.debut.slice(0, 10) === date)
        .sort((a, b) => a.debut.localeCompare(b.debut))
        .map((r) => (peutVoir(req.user, r)
          ? { id: r.id, heure: r.debut.slice(11), objet: r.objet, espace: espaceDe(r) }
          : { heure: r.debut.slice(11), objet: `Occupé – ${E.de(espaceDe(r)).court}`, espace: espaceDe(r), occupe: true }))
    }))
  }));
  res.json({ lundi, jours, elus, aujourdhui: D.todayParis(), espaces, mesEspaces: E.espacesDe(req.user) });
});

app.post('/api/creneaux', auth(CABINET), async (req, res) => {
  const { users, ponctuelles, absences, rdvs } = await contexte();
  const elus = users.filter((u) => (req.body.eluIds || []).includes(u.id));
  if (!elus.length) return res.json({ creneaux: [] });
  const lundi = D.mondayOf(D.isDay(req.body.semaine) ? req.body.semaine : D.todayParis());
  const autres = rdvs.filter((r) => r.id !== req.body.exclure);
  res.json({ lundi, creneaux: A.creneauxCommuns({ elus, ponctuelles, absences, rdvs: autres, lundi, duree: Number(req.body.duree) || 30, aujourdhui: D.todayParis() }) });
});

app.post('/api/verifier', auth(CABINET), async (req, res) => {
  const { users, ponctuelles, absences, rdvs } = await contexte();
  const elus = users.filter((u) => (req.body.eluIds || []).includes(u.id));
  if (!elus.length || !D.isDay(req.body.date) || !D.isTime(req.body.heure)) return res.json({ alertes: [] });
  res.json({ alertes: A.verifier({ elus, ponctuelles, absences, rdvs, debut: `${req.body.date}T${req.body.heure}`, duree: Number(req.body.duree) || 60, exclure: req.body.exclure, libelle: libelleConflit(req.user) }) });
});

function vueRdv(r, users) {
  return { ...r, espace: espaceDe(r), lieuTexte: A.lieuTexte(r), quand: D.libelleRdv(r.debut, r.duree),
    elus: r.eluIds.map((id) => { const u = users.find((x) => x.id === id); return { id, nom: u ? nomComplet(u) : '(compte supprimé)', envoi: (r.envois || {})[id] || null }; }) };
}

app.get('/api/rdvs', auth(CABINET), async (req, res) => {
  const { users, rdvs } = await contexte();
  const depuis = D.todayParis();
  const espaces = espacesDemandes(req.user, req.query.espace);
  const liste = rdvs.filter((r) => espaces.includes(espaceDe(r)) && (req.query.passes ? true : r.debut.slice(0, 10) >= depuis)).sort((a, b) => a.debut.localeCompare(b.debut));
  res.json({ rdvs: liste.map((r) => vueRdv(r, users)) });
});

app.get('/api/rdvs/:id', auth(CABINET), async (req, res) => {
  const r = await db.get('rdvs', req.params.id);
  if (!r || !peutVoir(req.user, r)) throw fail(404, 'Rendez-vous introuvable.');
  const piece = r.pieceId ? await db.get('pieces', r.pieceId) : null;
  res.json({ rdv: { ...vueRdv(r, await db.all('users')), pieceNom: piece ? piece.name : '' } });
});

async function envoyerA(r, ids, etat, users) {
  const resultats = [];
  for (const id of ids) {
    const u = users.find((x) => x.id === id);
    if (!u) continue;
    const out = await envoyer(r, u, etat);
    resultats.push({ ...out, etat });
  }
  return resultats;
}

app.post('/api/rdvs', auth(CABINET), async (req, res) => {
  const users = await db.all('users');
  const f = lireRdv(req.body, req.user, users);
  const id = newId();
  const pieceId = await enregistrerPiece(req.body.piece);
  let r = { id, ...f, pieceId, uid: `${id}@agenda-elus.tonnerre`, sequence: 0, statut: 'actif', creePar: nomComplet(req.user), creeLe: new Date().toISOString(), envois: {} };
  r = await db.set('rdvs', id, r);
  const envois = await envoyerA(r, r.eluIds, 'nouveau', users);
  for (const e of envois) r.envois[e.userId] = { le: new Date().toISOString(), etat: 'nouveau', ok: e.ok };
  r = await db.set('rdvs', id, r);
  await db.set('journal', newId(), { at: new Date().toISOString(), qui: nomComplet(req.user), action: 'Rendez-vous calé', objet: r.objet, debut: r.debut });
  res.json({ rdv: vueRdv(r, users), envois });
});

app.put('/api/rdvs/:id', auth(CABINET), async (req, res) => {
  const avant = await db.get('rdvs', req.params.id);
  if (!avant || avant.statut === 'annule' || !peutVoir(req.user, avant)) throw fail(404, 'Rendez-vous introuvable ou annulé.');
  const users = await db.all('users');
  const f = lireRdv(req.body, req.user, users);
  let pieceId = avant.pieceId;
  if (req.body.piece && req.body.piece.base64) pieceId = await enregistrerPiece(req.body.piece);
  if (req.body.retirerPiece) pieceId = null;
  const change = ['espace', 'objet', 'debut', 'duree', 'lieu', 'lieuAutre', 'interlocuteurs', 'note'].some((k) => String(f[k]) !== String(avant[k])) || pieceId !== avant.pieceId;
  let r = { ...avant, ...f, pieceId, sequence: (avant.sequence || 0) + 1, ...(f.debut !== avant.debut || f.duree !== avant.duree ? { ancienDebut: avant.debut, ancienDuree: avant.duree } : {}), modifieLe: new Date().toISOString(), envois: { ...(avant.envois || {}) } };
  r = await db.set('rdvs', r.id, r);
  const retires = avant.eluIds.filter((x) => !f.eluIds.includes(x));
  const ajoutes = f.eluIds.filter((x) => !avant.eluIds.includes(x));
  const gardes = f.eluIds.filter((x) => avant.eluIds.includes(x));
  const envois = [
    ...(await envoyerA(r, retires, 'annule', users)),
    ...(await envoyerA(r, ajoutes, 'nouveau', users)),
    ...(change ? await envoyerA(r, gardes, 'modifie', users) : [])
  ];
  for (const e of envois) { if (e.etat === 'annule') delete r.envois[e.userId]; else r.envois[e.userId] = { le: new Date().toISOString(), etat: e.etat, ok: e.ok }; }
  r = await db.set('rdvs', r.id, r);
  await db.set('journal', newId(), { at: new Date().toISOString(), qui: nomComplet(req.user), action: 'Rendez-vous modifié', objet: r.objet, debut: r.debut });
  res.json({ rdv: vueRdv(r, users), envois });
});

app.delete('/api/rdvs/:id', auth(CABINET), async (req, res) => {
  const avant = await db.get('rdvs', req.params.id);
  if (!avant || avant.statut === 'annule' || !peutVoir(req.user, avant)) throw fail(404, 'Rendez-vous introuvable ou déjà annulé.');
  const users = await db.all('users');
  let r = { ...avant, statut: 'annule', sequence: (avant.sequence || 0) + 1, annuleLe: new Date().toISOString(), annulePar: nomComplet(req.user) };
  r = await db.set('rdvs', r.id, r);
  const envois = await envoyerA(r, r.eluIds, 'annule', users);
  await db.set('journal', newId(), { at: new Date().toISOString(), qui: nomComplet(req.user), action: 'Rendez-vous annulé', objet: r.objet, debut: r.debut });
  res.json({ ok: true, envois });
});

/* ---------------- L'élu : ses rendez-vous ---------------- */
app.get('/api/moi/rdvs', auth(), async (req, res) => {
  const rdvs = (await db.all('rdvs')).filter((r) => r.eluIds.includes(req.user.id) && r.debut.slice(0, 10) >= D.todayParis())
    .sort((a, b) => a.debut.localeCompare(b.debut));
  res.json({ rdvs: rdvs.map((r) => ({ id: r.id, espace: espaceDe(r), objet: r.objet, debut: r.debut, quand: D.libelleRdv(r.debut, r.duree), lieuTexte: A.lieuTexte(r),
    interlocuteurs: r.interlocuteurs, note: r.note, statut: r.statut, modifie: !!r.ancienDebut && r.ancienDebut !== r.debut,
    ancien: r.ancienDebut && r.ancienDebut !== r.debut ? D.libelleRdv(r.ancienDebut, r.ancienDuree || r.duree) : '' })) });
});

app.post('/api/moi/rdvs/:id/renvoyer', auth(), async (req, res) => {
  const r = await db.get('rdvs', req.params.id);
  if (!r || !r.eluIds.includes(req.user.id)) throw fail(404, 'Introuvable.');
  const out = await envoyer(r, req.user, r.statut === 'annule' ? 'annule' : 'nouveau');
  if (!out.ok) throw fail(502, 'L’envoi a échoué : ' + out.erreur);
  res.json({ ok: true, message: `Invitation renvoyée à ${req.user.emailInvit || req.user.email}.` });
});

/* ---------------- Abonnement d'agenda (adresse personnelle et secrète par élu) ---------------- */
const ABO_PASSE_JOURS = 90; // rendez-vous passés conservés dans l'abonnement
const nouveauJeton = () => crypto.randomBytes(24).toString('base64url');
function adressesAbonnement(jeton) {
  const https = `${APP_URL()}/abonnement/${jeton}.ics`;
  const webcal = https.replace(/^https?:/, 'webcal:');
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}
function clientDe(ua) {
  ua = String(ua || '');
  if (/Google/i.test(ua)) return 'Google Agenda';
  if (/Microsoft|Outlook|Exchange/i.test(ua)) return 'Outlook';
  if (/iOS|iPhone|iPad|Mac ?OS|CalendarAgent|dataaccessd|CFNetwork/i.test(ua)) return 'Apple Calendrier';
  return '';
}
async function jetonDe(u) {
  if (u.abonnement && u.abonnement.jeton) return u;
  return db.set('users', u.id, { ...u, abonnement: { jeton: nouveauJeton(), creeLe: new Date().toISOString() } });
}

app.get('/api/moi/abonnement', auth(['elu']), async (req, res) => {
  const u = await jetonDe(req.user);
  res.json({ ...adressesAbonnement(u.abonnement.jeton), ...etatAbonnement(u) });
});

app.post('/api/moi/abonnement/renouveler', auth(['elu']), async (req, res) => {
  const u = await db.set('users', req.user.id, { ...req.user, abonnement: { jeton: nouveauJeton(), creeLe: new Date().toISOString() } });
  await db.set('journal', newId(), { at: new Date().toISOString(), qui: nomComplet(req.user), action: 'Adresse d’abonnement changée' });
  res.json({ ...adressesAbonnement(u.abonnement.jeton), ...etatAbonnement(u) });
});

app.get('/abonnement/:jeton', async (req, res) => {
  const jeton = String(req.params.jeton).replace(/\.ics$/i, '');
  const users = await db.all('users');
  const u = jeton.length >= 20 ? users.find((x) => x.abonnement && x.abonnement.jeton && safeEq(x.abonnement.jeton, jeton)) : null;
  if (!u || u.actif === false || u.role !== 'elu') return res.status(404).type('text').send('Adresse d’abonnement inconnue ou remplacée.');
  const depuis = D.addDays(D.todayParis(), -ABO_PASSE_JOURS);
  const rdvs = (await db.all('rdvs'))
    .filter((r) => r.statut !== 'annule' && (r.eluIds || []).includes(u.id) && r.debut.slice(0, 10) >= depuis)
    .sort((a, b) => a.debut.localeCompare(b.debut))
    .map((r) => { const e = enrichir(r); return { ...e, categorie: E.de(e.espace).court }; });
  // trace de lecture (au plus une écriture par heure, pour ménager Firestore)
  const a = u.abonnement;
  const client = clientDe(req.headers['user-agent']) || a.client || '';
  if (!a.dernierAcces || Date.now() - Date.parse(a.dernierAcces) > 3600000 || client !== (a.client || '')) {
    await db.set('users', u.id, { ...u, abonnement: { ...a, dernierAcces: new Date().toISOString(), client } });
  }
  const nom = `Agenda des élus – ${nomComplet(u)}`;
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="agenda-elus.ics"', 'Cache-Control': 'private, max-age=300', 'X-Robots-Tag': 'noindex' });
  res.send(ICS.calendrier(rdvs, { nom }));
});

/* Fichier d'invitation (lien de secours dans le courriel) */
app.get('/ics/:rdvId/:userId/:sig', async (req, res) => {
  if (!safeEq(icsSig(req.params.rdvId, req.params.userId), req.params.sig)) return res.status(404).send('Lien invalide.');
  const [r, u] = await Promise.all([db.get('rdvs', req.params.rdvId), db.get('users', req.params.userId)]);
  if (!r || !u) return res.status(404).send('Rendez-vous introuvable.');
  const method = r.statut === 'annule' || !r.eluIds.includes(u.id) ? 'CANCEL' : 'REQUEST';
  const ics = ICS.invitation(enrichir(r), { nom: nomComplet(u), email: u.emailInvit || u.email }, ORGANISATEUR(espaceDe(r)), method);
  res.set({ 'Content-Type': `text/calendar; charset=utf-8; method=${method}`, 'Content-Disposition': `attachment; filename="${method === 'CANCEL' ? 'annulation' : 'invitation'}.ics"` });
  res.send(ics);
});

/* ---------------- Administration des utilisateurs ---------------- */
app.get('/api/users', auth(['admin']), async (req, res) => {
  const users = (await db.all('users')).sort((a, b) => (a.ordre ?? 999) - (b.ordre ?? 999) || a.nom.localeCompare(b.nom, 'fr'));
  res.json({ users: users.map(publicUser), roles: ROLES, me: req.user.id });
});

function lireUser(b, partiel, avant) {
  const out = {};
  for (const k of ['civilite', 'prenom', 'nom', 'rattachement']) if (!partiel || k in b) out[k] = clean(b[k], 160);
  if ('fonction' in b) out.fonction = clean(b.fonction, 300);
  if ('espace' in b) out.espace = E.IDS.includes(b.espace) ? b.espace : 'ville';
  if ('alias' in b) {
    out.alias = [...new Set((Array.isArray(b.alias) ? b.alias : String(b.alias || '').split(/[\s,;]+/)).map((a) => clean(a, 160).toLowerCase()).filter(Boolean))];
    if (out.alias.some((a) => !isEmail(a))) throw fail(400, 'Adresse supplémentaire invalide.');
  }
  if ('mandats' in b) {
    const prec = avant ? E.mandats(avant) : {};
    out.mandats = {};
    for (const k of E.IDS) {
      const f = b.mandats && b.mandats[k] != null ? clean(b.mandats[k], 300) : null;
      if (f) out.mandats[k] = { ...(prec[k] || { ordre: 500 }), fonction: f };
    }
  }
  if (!partiel || 'email' in b) {
    out.email = clean(b.email, 160).toLowerCase();
    if (!isEmail(out.email)) throw fail(400, 'Adresse e-mail invalide.');
  }
  if (!partiel && !out.nom) throw fail(400, 'Le nom est obligatoire.');
  if (!partiel || 'role' in b) { if (!ROLES[b.role]) throw fail(400, 'Rôle inconnu.'); out.role = b.role; }
  if ('actif' in b) out.actif = !!b.actif;
  const role = out.role || (avant && avant.role);
  if (role === 'elu' && 'mandats' in b && !Object.keys(out.mandats).length) throw fail(400, 'Indiquez au moins un mandat (Ville ou CCLTB).');
  if (role === 'secretariat' && !partiel && !out.espace) out.espace = 'ville';
  return out;
}
const nbAdmins = (users) => users.filter((u) => u.role === 'admin' && u.actif !== false).length;

app.post('/api/users', auth(['admin']), async (req, res) => {
  const f = lireUser(req.body, false);
  const users = await db.all('users');
  if (users.some((u) => [u.email, ...(u.alias || [])].includes(f.email))) throw fail(409, 'Cette adresse existe déjà.');
  if (f.role === 'elu' && !f.mandats) throw fail(400, 'Indiquez au moins un mandat (Ville ou CCLTB).');
  if (f.role === 'elu') f.fonction = Object.values(f.mandats).map((m) => m.fonction).join(' · '); else delete f.mandats;
  const id = newId();
  const u = await db.set('users', id, { ...f, actif: true, emailInvit: f.email, agenda: null, rappelVeille: true, creneaux: {}, ordre: 500, createdAt: new Date().toISOString() });
  if (req.body.envoyerLien) await envoyerLien(u);
  res.json({ user: publicUser(u) });
});

app.patch('/api/users/:id', auth(['admin']), async (req, res) => {
  const u = await db.get('users', req.params.id);
  if (!u) throw fail(404, 'Utilisateur introuvable.');
  const f = lireUser(req.body, true, u);
  const users = await db.all('users');
  const autres = users.filter((x) => x.id !== u.id).flatMap((x) => [x.email, ...(x.alias || [])]);
  if ([f.email, ...(f.alias || [])].some((a) => a && autres.includes(a))) throw fail(409, 'Cette adresse est déjà utilisée.');
  if (f.mandats && (f.role || u.role) === 'elu') f.fonction = Object.values(f.mandats).map((m) => m.fonction).join(' · ');
  else delete f.mandats;
  const perdAdmin = u.role === 'admin' && ((f.role && f.role !== 'admin') || f.actif === false);
  if (perdAdmin && nbAdmins(users) <= 1) throw fail(400, 'Il doit rester au moins un administrateur.');
  const patch = { ...u, ...f };
  if (f.email && u.emailInvit === u.email) patch.emailInvit = f.email;
  if ((f.role && f.role !== u.role) || f.actif === false || (f.espace && f.espace !== u.espace && u.role === 'secretariat')) patch.sessionVersion = (u.sessionVersion || 0) + 1;
  res.json({ user: publicUser(await db.set('users', u.id, patch)) });
});

async function envoyerLien(u) {
  const raw = crypto.randomBytes(32).toString('base64url');
  await db.set('tokens', crypto.createHash('sha256').update(raw).digest('hex'), { userId: u.id, exp: Date.now() + 7 * 24 * 3600000 });
  const m = C.lienConnexion(u, `${APP_URL()}/auth?t=${raw}`, E.espacesDe(u)[0]);
  m.html = m.html.replace('valable 30 minutes', 'valable 7 jours');
  return mail.send({ to: u.email, from: E.de(E.espacesDe(u)[0]).from(), ...m });
}
app.post('/api/users/:id/lien', auth(['admin']), async (req, res) => {
  const u = await db.get('users', req.params.id);
  if (!u || u.actif === false) throw fail(404, 'Utilisateur introuvable ou désactivé.');
  const out = await envoyerLien(u);
  res.json({ ok: true, envoye: out.sent });
});

/* ---------------- Rappel de la veille (déclenché chaque matin) ---------------- */
async function rappels() {
  const demain = D.addDays(D.todayParis(), 1);
  const [users, rdvs] = await Promise.all([db.all('users'), db.all('rdvs')]);
  let n = 0;
  for (const u of users.filter((x) => x.role === 'elu' && x.actif !== false && x.rappelVeille !== false)) {
    const deja = await db.get('rappels', `${u.id}-${demain}`);
    if (deja) continue;
    const liste = rdvs.filter((r) => r.statut !== 'annule' && r.eluIds.includes(u.id) && r.debut.slice(0, 10) === demain)
      .sort((a, b) => a.debut.localeCompare(b.debut)).map(enrichir);
    if (!liste.length) continue;
    const esp = liste.every((r) => r.espace === 'ccltb') ? 'ccltb' : 'ville';
    const m = C.rappel({ civilite: u.civilite, nom: u.civilite ? u.nom : nomComplet(u) }, liste, esp);
    try { await mail.send({ to: u.emailInvit || u.email, from: E.de(esp).from(), ...m }); n++; } catch (e) { console.error('[rappel]', e.message); continue; }
    await db.set('rappels', `${u.id}-${demain}`, { at: new Date().toISOString() });
  }
  return n;
}
app.all('/cron/rappels', async (req, res) => {
  const key = req.headers['x-cron-key'] || req.query.key;
  if (!process.env.CRON_KEY || !safeEq(key || '', process.env.CRON_KEY)) return res.status(401).json({ error: 'clé refusée' });
  res.json({ ok: true, envoyes: await rappels() });
});

app.get('/sante', (req, res) => res.json({ ok: true }));

/* ---------------- Pages ---------------- */
app.get('/api/config', (req, res) => res.json({ portail: (process.env.PORTAIL_URL || '').replace(/\/$/, ''), appId: process.env.PORTAIL_APP_ID || 'agenda' }));
const fs = require('fs');
const page = () => fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8')
  .replace('<!--BARRE-->', process.env.PORTAIL_URL ? `<script src="${process.env.PORTAIL_URL.replace(/\/$/, '')}/barre.js" data-app="${process.env.PORTAIL_APP_ID || 'agenda'}" defer></script>` : '');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, index: false }));
app.get('*', (req, res) => res.type('html').send(page()));

app.use((err, req, res, next) => {
  if (!err.expose) console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Erreur interne.' });
});

/* ---------------- Démarrage ---------------- */
async function demarrer() {
  if (PROD && !process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error('FIREBASE_SERVICE_ACCOUNT manquante : sans elle, les données seraient perdues à chaque redémarrage.');
  if (!SECRET) {
    let s = await db.get('config', 'secrets');
    if (!s) s = await db.set('config', 'secrets', { session: crypto.randomBytes(32).toString('base64url') });
    SECRET = s.session;
  }
  const n = await seed();
  if (n) console.log(`[démarrage] ${n} fiches créées d'après l'organigramme`);
  const m = await migrer();
  if (m) console.log(`[démarrage] extension CCLTB : ${m} fiches créées ou complétées`);
}
if (require.main === module) {
  demarrer().then(() => {
    const port = Number(process.env.PORT) || 3000;
    app.listen(port, () => console.log(`Agenda des élus sur ${APP_URL()} (stockage : ${db.name})`));
  }).catch((e) => { console.error('[démarrage] ÉCHEC : ' + e.message); process.exit(1); });
}

module.exports = { app, demarrer, rappels };
