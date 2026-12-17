'use strict';
/**
 * Invitations d'agenda au format iCalendar (RFC 5545 / iMIP) :
 * reconnues par Outlook, Google Agenda et Apple Calendrier.
 * Même UID + SEQUENCE croissante : une modification met à jour le rendez-vous,
 * METHOD:CANCEL le retire de l'agenda.
 */
const D = require('./dates');

const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'
];

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const local = (inst) => inst.replace(/[-:]/g, '') + '00';
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Repli des lignes à 75 octets (exigé par la norme). */
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * @param {object} rdv  { uid, sequence, objet, debut, duree, lieuTexte, description }
 * @param {object} elu  { nom, email }
 * @param {object} org  { nom, email }
 * @param {'REQUEST'|'CANCEL'} method
 */
function invitation(rdv, elu, org, method = 'REQUEST') {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ville de Tonnerre et CCLTB//Agenda des elus//FR', 'CALSCALE:GREGORIAN', `METHOD:${method}`,
    ...VTIMEZONE,
    'BEGIN:VEVENT',
    `UID:${rdv.uid}`,
    `SEQUENCE:${rdv.sequence || 0}`,
    `DTSTAMP:${stamp()}`,
    `DTSTART;TZID=Europe/Paris:${local(rdv.debut)}`,
    `DTEND;TZID=Europe/Paris:${local(D.finDe(rdv.debut, rdv.duree))}`,
    `SUMMARY:${esc(rdv.objet)}`,
    `LOCATION:${esc(rdv.lieuTexte)}`,
    `DESCRIPTION:${esc(rdv.description)}`,
    `ORGANIZER;CN=${esc(org.nom)}:mailto:${org.email}`,
    `ATTENDEE;CN=${esc(elu.nom)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${elu.email}`,
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
    ...(method === 'CANCEL' ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(rdv.objet)}`, 'TRIGGER:-PT30M', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR'
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * Calendrier d'abonnement d'un élu (lu régulièrement par son agenda : Outlook, Google, Apple).
 * Pas de METHOD de messagerie ni de participants : c'est un calendrier publié, en lecture seule.
 * Les UID sont distincts de ceux des invitations, pour ne jamais modifier ni supprimer
 * le rendez-vous que l'élu aurait accepté depuis le courriel.
 * @param {object[]} rdvs  rendez-vous enrichis (lieuTexte, description), non annulés
 * @param {object} opts    { nom, ttlMinutes }
 */
function calendrier(rdvs, { nom = 'Agenda des élus', ttlMinutes = 60 } = {}) {
  const ttl = `PT${ttlMinutes}M`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ville de Tonnerre et CCLTB//Agenda des elus//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(nom)}`, 'X-WR-TIMEZONE:Europe/Paris', `X-PUBLISHED-TTL:${ttl}`, `REFRESH-INTERVAL;VALUE=DURATION:${ttl}`,
    ...VTIMEZONE
  ];
  for (const r of rdvs) {
    const modif = (r.modifieLe || r.creeLe || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:abo-${r.uid}`,
      `SEQUENCE:${r.sequence || 0}`,
      `DTSTAMP:${stamp()}`,
      `LAST-MODIFIED:${modif}`,
      `DTSTART;TZID=Europe/Paris:${local(r.debut)}`,
      `DTEND;TZID=Europe/Paris:${local(D.finDe(r.debut, r.duree))}`,
      `SUMMARY:${esc(r.objet)}`,
      `LOCATION:${esc(r.lieuTexte)}`,
      `DESCRIPTION:${esc(r.description)}`,
      `CATEGORIES:${esc(r.categorie || '')}`,
      'STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'CLASS:PRIVATE',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(r.objet)}`, 'TRIGGER:-PT30M', 'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Lien « Ajouter à Google Agenda » (rendez-vous prérempli). */
function lienGoogle(rdv) {
  const fin = D.finDe(rdv.debut, rdv.duree);
  const u = new URL('https://calendar.google.com/calendar/render');
  u.searchParams.set('action', 'TEMPLATE');
  u.searchParams.set('text', rdv.objet);
  u.searchParams.set('dates', `${local(rdv.debut)}/${local(fin)}`);
  u.searchParams.set('ctz', 'Europe/Paris');
  u.searchParams.set('location', rdv.lieuTexte || '');
  u.searchParams.set('details', rdv.description || '');
  return u.toString();
}

/** Lien « Ajouter à Outlook » (Outlook sur le web : Microsoft 365). */
function lienOutlookWeb(rdv) {
  const fin = D.finDe(rdv.debut, rdv.duree);
  const u = new URL('https://outlook.office.com/calendar/0/deeplink/compose');
  u.searchParams.set('path', '/calendar/action/compose');
  u.searchParams.set('rru', 'addevent');
  u.searchParams.set('subject', rdv.objet);
  u.searchParams.set('startdt', `${rdv.debut}:00${D.offsetParis(rdv.debut)}`);
  u.searchParams.set('enddt', `${fin}:00${D.offsetParis(fin)}`);
  u.searchParams.set('location', rdv.lieuTexte || '');
  u.searchParams.set('body', rdv.description || '');
  return u.toString();
}

module.exports = { invitation, calendrier, lienGoogle, lienOutlookWeb, fold };
