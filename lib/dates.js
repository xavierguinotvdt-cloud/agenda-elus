'use strict';
/* Dates locales de Paris sous forme de texte : jour 'YYYY-MM-DD', instant 'YYYY-MM-DDTHH:MM'. */

const PLAGES = {
  matin: { label: 'Matin', debut: '08:00', fin: '12:00' },
  apresmidi: { label: 'Après-midi', debut: '14:00', fin: '18:00' },
  soiree: { label: 'Soirée', debut: '18:00', fin: '21:00' }
};
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const JOURS_COURTS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isTime = (s) => /^\d{2}:\d{2}$/.test(s || '');
/** 0 = lundi … 6 = dimanche */
const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
function addDays(d, n) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
const mondayOf = (d) => addDays(d, -dow(d));
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

function partsParis(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const todayParis = () => partsParis().day;

/** Décalage horaire de Paris pour un instant local donné, ex. '+01:00'. */
function offsetParis(local) {
  const guess = new Date(local + ':00Z');
  for (const h of [1, 2]) {
    const utc = new Date(guess.getTime() - h * 3600000);
    const p = partsParis(utc);
    if (`${p.day}T${p.time}` === local.slice(0, 16)) return `+0${h}:00`;
  }
  return '+01:00';
}

/** Fin d'un rendez-vous (instant local) à partir du début et de la durée en minutes. */
function finDe(debut, duree) {
  const [d, t] = debut.split('T');
  const total = toMin(t) + Number(duree);
  return `${addDays(d, Math.floor(total / 1440))}T${fromMin(total % 1440)}`;
}

function jourLong(d) {
  const [y, m, j] = d.split('-').map(Number);
  return `${JOURS[dow(d)]} ${j === 1 ? '1er' : j} ${MOIS[m - 1]} ${y}`;
}
const heure = (t) => t.replace(':', 'h').replace(/h00$/, 'h');
function libelleRdv(debut, duree) {
  const [d, t] = debut.split('T');
  const fin = finDe(debut, duree).split('T')[1];
  return `${jourLong(d)}, ${heure(t)} – ${heure(fin)}`;
}

module.exports = { PLAGES, JOURS, JOURS_COURTS, MOIS, isDay, isTime, dow, addDays, mondayOf, toMin, fromMin, todayParis, partsParis, offsetParis, finDe, jourLong, heure, libelleRdv };
