'use strict';
/* Règles : disponibilités, absences, créneaux communs, conflits. Minutes depuis minuit pour les calculs. */
const D = require('./dates');

const LIEUX = {
  reunion: 'Salle de réunion – Mairie de Tonnerre',
  cm: 'Salle du conseil municipal – Mairie de Tonnerre'
};
const lieuTexte = (r) => (r.lieu === 'autre' ? (r.lieuAutre || 'Lieu à préciser') : LIEUX[r.lieu] || r.lieu || '');

function merge(iv) {
  const s = iv.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}
function intersect(a, b) {
  const out = [];
  for (const x of a) for (const y of b) {
    const s = Math.max(x[0], y[0]), e = Math.min(x[1], y[1]);
    if (e > s) out.push([s, e]);
  }
  return merge(out);
}
function subtract(a, b) {
  let cur = merge(a);
  for (const y of b) {
    const next = [];
    for (const x of cur) {
      if (y[1] <= x[0] || y[0] >= x[1]) { next.push(x); continue; }
      if (y[0] > x[0]) next.push([x[0], y[0]]);
      if (y[1] < x[1]) next.push([y[1], x[1]]);
    }
    cur = next;
  }
  return cur;
}

const estAbsent = (absences, userId, date) => absences.some((a) => a.userId === userId && a.du <= date && date <= a.au);

/** Disponibilités déclarées d'un élu pour un jour (créneaux habituels + ponctuels), en minutes. */
function dispos(user, ponctuelles, date) {
  const iv = [];
  const j = D.dow(date);
  for (const [k, p] of Object.entries(D.PLAGES)) {
    if (user.creneaux && user.creneaux[`${j}-${k}`]) iv.push([D.toMin(p.debut), D.toMin(p.fin)]);
  }
  for (const p of ponctuelles) if (p.userId === user.id && p.date === date) iv.push([D.toMin(p.debut), D.toMin(p.fin)]);
  return merge(iv);
}

/** Rendez-vous actifs d'un élu un jour donné, en minutes (fin plafonnée à minuit). */
function occupe(rdvs, userId, date, exclure) {
  return rdvs.filter((r) => r.statut !== 'annule' && r.id !== exclure && (r.eluIds || []).includes(userId) && r.debut.slice(0, 10) === date)
    .map((r) => { const s = D.toMin(r.debut.slice(11)); return [s, Math.min(1440, s + Number(r.duree))]; });
}

/** Créneaux libres communs aux élus choisis sur 7 jours à partir de `lundi` (à partir d'aujourd'hui), d'au moins `duree` minutes. */
function creneauxCommuns({ elus, ponctuelles, absences, rdvs, lundi, duree = 30, aujourdhui }) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const date = D.addDays(lundi, i);
    if (aujourdhui && date < aujourdhui) continue;
    let libre = [[0, 1440]];
    for (const u of elus) {
      if (estAbsent(absences, u.id, date)) { libre = []; break; }
      libre = subtract(intersect(libre, dispos(u, ponctuelles, date)), occupe(rdvs, u.id, date));
    }
    for (const [s, e] of libre) if (e - s >= duree) out.push({ date, debut: D.fromMin(s), fin: D.fromMin(e) });
  }
  return out;
}

/** Alertes pour un créneau précis (le cabinet peut confirmer quand même). */
function verifier({ elus, ponctuelles, absences, rdvs, debut, duree, exclure }) {
  const date = debut.slice(0, 10);
  const s = D.toMin(debut.slice(11)), e = Math.min(1440, s + Number(duree));
  return elus.map((u) => {
    const nom = `${u.prenom} ${u.nom}`;
    if (estAbsent(absences, u.id, date)) return { userId: u.id, nom, niveau: 'alerte', texte: `${nom} : absent(e) ce jour-là.` };
    const conflit = rdvs.find((r) => r.statut !== 'annule' && r.id !== exclure && (r.eluIds || []).includes(u.id) && r.debut.slice(0, 10) === date
      && (() => { const rs = D.toMin(r.debut.slice(11)); return rs < e && s < rs + Number(r.duree); })());
    if (conflit) return { userId: u.id, nom, niveau: 'alerte', texte: `${nom} : déjà un rendez-vous à ${D.heure(conflit.debut.slice(11))} (${conflit.objet}).` };
    const ok = dispos(u, ponctuelles, date).some(([a, b]) => a <= s && e <= b);
    if (!ok) return { userId: u.id, nom, niveau: 'attention', texte: `${nom} : hors de ses disponibilités déclarées.` };
    return { userId: u.id, nom, niveau: 'ok', texte: `${nom} : disponible.` };
  });
}

module.exports = { LIEUX, lieuTexte, merge, intersect, subtract, dispos, occupe, estAbsent, creneauxCommuns, verifier };
