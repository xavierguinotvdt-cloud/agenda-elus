'use strict';
/* Tests de bout en bout (stockage JSON temporaire, courriels en file d'attente). Lancer : npm test */
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-test-'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
Object.assign(process.env, {
  DATA_FILE: path.join(dir, 'agenda.json'), SESSION_SECRET: 'secret-de-test', CRON_KEY: 'cle-cron', APP_URL: 'http://localhost:3999',
  PORTAIL_URL: 'https://portail.test', PORTAIL_APP_ID: 'agenda', PORTAIL_CLE_CONNECTEUR: 'cle-connecteur',
  PORTAIL_CLE_PUBLIQUE: publicKey.export({ type: 'spki', format: 'pem' })
});
for (const k of ['FIREBASE_SERVICE_ACCOUNT', 'BREVO_API_KEY', 'BREVO_SMTP_USER', 'BREVO_SMTP_KEY', 'NODE_ENV']) delete process.env[k];

const { app, demarrer } = require('../server');
const { outbox } = require('../lib/mail');
const D = require('../lib/dates');

let base;
let ok = 0;
async function t(nom, fn) {
  try { await fn(); ok++; console.log('  ✓ ' + nom); } catch (e) { console.error('  ✗ ' + nom + '\n    ' + (e.stack || e)); process.exitCode = 1; }
}
async function req(method, url, { body, cookie, headers = {} } = {}) {
  const r = await fetch(base + url, { method, redirect: 'manual', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, data: type.includes('json') ? await r.json() : await r.text() };
}
async function connexion(email) {
  const avant = outbox.length;
  await req('POST', '/api/lien', { body: { email } });
  const m = outbox.slice(avant).find((x) => x.to === email);
  assert(m, 'lien non envoyé à ' + email);
  const lien = m.html.match(/\/auth\?t=([\w-]+)/)[0];
  const r = await req('GET', lien);
  assert.strictEqual(r.status, 302);
  return r.headers.get('set-cookie').split(';')[0];
}
const jeton = (claims) => {
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ iss: 'https://portail.test', aud: 'agenda', exp: Math.floor(Date.now() / 1000) + 90, nonce: crypto.randomUUID(), ...claims })).toString('base64url');
  return `${h}.${p}.${crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), privateKey).toString('base64url')}`;
};

(async () => {
  await demarrer();
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const lundiProchain = D.addDays(D.mondayOf(D.todayParis()), 7);
  const mardi = D.addDays(lundiProchain, 1);
  let xavier, sylvie, lenoir, orgel, rdvId, users;

  console.log('Connexion et droits');
  await t('fiches de départ : 16 élus Ville + 7 VP CCLTB de plus (Orgel et Lenoir ont les deux mandats) + 3 au cabinet', async () => {
    xavier = await connexion('dircab-tonnerre@mairie-tonnerre.fr');
    users = (await req('GET', '/api/users', { cookie: xavier })).data.users;
    assert.strictEqual(users.filter((u) => u.role === 'elu').length, 23);
    assert.strictEqual(users.filter((u) => u.role === 'elu' && u.mandats.ville).length, 16);
    assert.strictEqual(users.filter((u) => u.role === 'elu' && u.mandats.ccltb).length, 9);
    const lenoir = users.find((u) => u.nom === 'Lenoir');
    assert.deepStrictEqual(Object.keys(lenoir.mandats).sort(), ['ccltb', 'ville']);
    assert.match(lenoir.mandats.ccltb.fonction, /^9e vice-président – Fonctions supports/);
    assert.deepStrictEqual(lenoir.alias, ['pascal.lenoir@ccltb.fr']);
    assert.strictEqual(users.find((u) => u.nom === 'Giotopoulou-David').mandats.ccltb.fonction.slice(0, 19), '8e vice-présidente ');
    assert.strictEqual(users.find((u) => u.email === 'contact@ccltb.fr').espace, 'ccltb');
    assert.strictEqual(users.find((u) => u.email === 'secretariat@mairie-tonnerre.fr').espace, 'ville');
    assert.deepStrictEqual(users.filter((u) => u.role === 'admin').map((u) => u.nom), ['Guinot']);
    assert.strictEqual(users.find((u) => u.email === 'secretariat@mairie-tonnerre.fr').role, 'secretariat');
  });
  await t('adresse inconnue : même réponse, aucun courriel', async () => {
    const n = outbox.length;
    const r = await req('POST', '/api/lien', { body: { email: 'inconnu@exemple.fr' } });
    assert.strictEqual(r.status, 200); assert.strictEqual(outbox.length, n);
  });
  await t('un lien de connexion ne sert qu’une fois', async () => {
    const n = outbox.length;
    await req('POST', '/api/lien', { body: { email: 'secretariat@mairie-tonnerre.fr' } });
    const lien = outbox[n].html.match(/\/auth\?t=([\w-]+)/)[0];
    const r1 = await req('GET', lien); const r2 = await req('GET', lien);
    assert.strictEqual(r1.headers.get('location'), '/'); assert.strictEqual(r2.headers.get('location'), '/?erreur=lien');
    sylvie = r1.headers.get('set-cookie').split(';')[0];
  });
  await t('sans session : 401 ; élu sur une page cabinet : 403 ; secrétariat sur Utilisateurs : 403', async () => {
    assert.strictEqual((await req('GET', '/api/planning')).status, 401);
    lenoir = await connexion('p.lenoir@mairie-tonnerre.fr');
    assert.strictEqual((await req('GET', '/api/planning', { cookie: lenoir })).status, 403);
    assert.strictEqual((await req('GET', '/api/users', { cookie: sylvie })).status, 403);
    assert.strictEqual((await req('GET', '/api/planning', { cookie: sylvie })).status, 200);
  });

  console.log('Côté élu');
  await t('réglage de l’agenda (Outlook) et de l’adresse de réception', async () => {
    const r = await req('PUT', '/api/moi/reglage', { cookie: lenoir, body: { agenda: 'outlook', emailInvit: 'pascal.lenoir@exemple.fr', rappelVeille: true } });
    assert.strictEqual(r.data.user.agenda, 'outlook'); assert.strictEqual(r.data.user.emailInvit, 'pascal.lenoir@exemple.fr');
    assert.strictEqual((await req('PUT', '/api/moi/reglage', { cookie: lenoir, body: { agenda: 'minitel', emailInvit: 'a@b.fr' } })).status, 400);
  });
  await t('créneaux habituels : mardi matin et après-midi', async () => {
    const r = await req('PUT', '/api/moi/creneaux', { cookie: lenoir, body: { creneaux: { '1-matin': true, '1-apresmidi': true, 'x-pirate': true } } });
    assert.deepStrictEqual(Object.keys(r.data.user.creneaux).sort(), ['1-apresmidi', '1-matin']);
  });
  await t('disponibilité ponctuelle et absence (et refus des dates incohérentes)', async () => {
    assert.strictEqual((await req('POST', '/api/moi/ponctuelles', { cookie: lenoir, body: { date: D.addDays(lundiProchain, 3), debut: '18:30', fin: '20:00' } })).status, 200);
    assert.strictEqual((await req('POST', '/api/moi/ponctuelles', { cookie: lenoir, body: { date: mardi, debut: '12:00', fin: '10:00' } })).status, 400);
    assert.strictEqual((await req('POST', '/api/moi/absences', { cookie: lenoir, body: { du: D.addDays(lundiProchain, 4), au: D.addDays(lundiProchain, 4), motif: 'Congé' } })).status, 200);
    assert.strictEqual((await req('GET', '/api/moi/absences', { cookie: lenoir })).data.items.length, 1);
  });
  await t('le planning du cabinet reflète tout cela', async () => {
    const p = (await req('GET', `/api/planning?semaine=${lundiProchain}`, { cookie: sylvie })).data;
    const pl = p.elus.find((e) => e.nom === 'Pascal Lenoir');
    assert.strictEqual(p.elus[0].nom, 'Pascal Lenoir', 'ordre de l’organigramme');
    assert.deepStrictEqual(pl.jours[1].dispos, [{ debut: '08:00', fin: '12:00' }, { debut: '14:00', fin: '18:00' }]);
    assert.deepStrictEqual(pl.jours[3].dispos, [{ debut: '18:30', fin: '20:00' }]);
    assert.strictEqual(pl.jours[4].absent, true);
  });

  console.log('Calage des rendez-vous');
  await t('créneaux libres et vérification', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const c = (await req('POST', '/api/creneaux', { cookie: sylvie, body: { eluIds: [lid], semaine: lundiProchain, duree: 60 } })).data;
    assert.deepStrictEqual(c.creneaux.map((x) => `${x.date} ${x.debut}`), [`${mardi} 08:00`, `${mardi} 14:00`, `${D.addDays(lundiProchain, 3)} 18:30`]);
    const v = (await req('POST', '/api/verifier', { cookie: sylvie, body: { eluIds: [lid], date: D.addDays(lundiProchain, 4), heure: '10:00', duree: 60 } })).data;
    assert.strictEqual(v.alertes[0].niveau, 'alerte');
    const v2 = (await req('POST', '/api/verifier', { cookie: sylvie, body: { eluIds: [lid], date: mardi, heure: '13:00', duree: 60 } })).data;
    assert.strictEqual(v2.alertes[0].niveau, 'attention');
  });
  await t('caler un rendez-vous : invitation .ics REQUEST au bon destinataire', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const n = outbox.length;
    const r = await req('POST', '/api/rdvs', { cookie: sylvie, body: { objet: 'Point budget 2027', eluIds: [lid], date: mardi, heure: '09:00', duree: 60, lieu: 'reunion', interlocuteurs: 'M. Martin, DGFiP', note: 'Apporter le BP', piece: { name: 'ordre-du-jour.txt', type: 'text/plain', base64: Buffer.from('ODJ').toString('base64') } } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    rdvId = r.data.rdv.id;
    const m = outbox[n];
    assert.strictEqual(m.to, 'pascal.lenoir@exemple.fr');
    assert.match(m.subject, /Point budget 2027/);
    assert.match(m.html, /Monsieur Lenoir/);
    assert.match(m.ics.content, /METHOD:REQUEST/); assert.match(m.ics.content, /SEQUENCE:0/);
    assert.match(m.ics.content, new RegExp(`DTSTART;TZID=Europe/Paris:${mardi.replace(/-/g, '')}T090000`));
    assert.match(m.ics.content, /BEGIN:VTIMEZONE/);
    assert.ok(m.ics.content.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lignes repliées à 75 octets');
    assert.strictEqual(m.pieces[0].name, 'ordre-du-jour.txt');
  });
  await t('« Autre » sans précision : refusé ; objet vide : refusé', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    assert.strictEqual((await req('POST', '/api/rdvs', { cookie: sylvie, body: { objet: 'X', eluIds: [lid], date: mardi, heure: '15:00', duree: 60, lieu: 'autre' } })).status, 400);
    assert.strictEqual((await req('POST', '/api/rdvs', { cookie: sylvie, body: { objet: '', eluIds: [lid], date: mardi, heure: '15:00', duree: 60 } })).status, 400);
  });
  await t('conflit signalé sur le même créneau', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const v = (await req('POST', '/api/verifier', { cookie: sylvie, body: { eluIds: [lid], date: mardi, heure: '09:30', duree: 30 } })).data;
    assert.strictEqual(v.alertes[0].niveau, 'alerte'); assert.match(v.alertes[0].texte, /Point budget/);
  });
  await t('modifier (heure + ajout d’une élue) : SEQUENCE 1 pour Lenoir, invitation neuve pour Mme Orgel', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id, oid = users.find((u) => u.nom === 'Orgel').id;
    const n = outbox.length;
    const r = await req('PUT', '/api/rdvs/' + rdvId, { cookie: sylvie, body: { objet: 'Point budget 2027', eluIds: [lid, oid], date: mardi, heure: '10:00', duree: 60, lieu: 'cm' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const envoyes = outbox.slice(n);
    assert.strictEqual(envoyes.length, 2);
    const aLenoir = envoyes.find((m) => m.to === 'pascal.lenoir@exemple.fr');
    assert.match(aLenoir.ics.content, /SEQUENCE:1/); assert.match(aLenoir.subject, /modifi/i); assert.match(aLenoir.ics.content, /Salle du conseil municipal/);
    assert.match(envoyes.find((m) => m.to === 'e.orgel@mairie-tonnerre.fr').html, /Madame Orgel/);
    assert.strictEqual(aLenoir.pieces.length, 1, 'la pièce jointe suit la modification');
  });
  await t('retirer un élu : il reçoit une annulation (CANCEL), l’autre rien si rien ne change', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const n = outbox.length;
    await req('PUT', '/api/rdvs/' + rdvId, { cookie: sylvie, body: { objet: 'Point budget 2027', eluIds: [lid], date: mardi, heure: '10:00', duree: 60, lieu: 'cm' } });
    const envoyes = outbox.slice(n);
    assert.strictEqual(envoyes.length, 1);
    assert.strictEqual(envoyes[0].to, 'e.orgel@mairie-tonnerre.fr'); assert.match(envoyes[0].ics.content, /METHOD:CANCEL/);
  });
  await t('lien .ics signé : valide pour l’élu, CANCEL pour l’élue retirée, refusé si la signature est fausse', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id, oid = users.find((u) => u.nom === 'Orgel').id;
    const url = (outbox.filter((m) => m.to === 'pascal.lenoir@exemple.fr').pop().html.match(/\/ics\/[^"']+/) || [])[0];
    assert(url, 'lien .ics présent dans le courriel');
    const r = await req('GET', url);
    assert.strictEqual(r.status, 200); assert.match(r.data, /METHOD:REQUEST/);
    const urlO = url.replace(lid, oid);
    assert.strictEqual((await req('GET', urlO)).status, 404);
    const vraiO = (outbox.filter((m) => m.to === 'e.orgel@mairie-tonnerre.fr').pop().html.match(/\/ics\/[^"']+/) || [])[0];
    assert.match((await req('GET', vraiO)).data, /METHOD:CANCEL/);
  });
  await t('l’élu voit son rendez-vous (avec l’ancien horaire) et peut se le renvoyer', async () => {
    const r = (await req('GET', '/api/moi/rdvs', { cookie: lenoir })).data.rdvs;
    assert.strictEqual(r.length, 1); assert.ok(r[0].ancien); assert.match(r[0].lieuTexte, /^Salle du conseil municipal/);
    const n = outbox.length;
    assert.strictEqual((await req('POST', `/api/moi/rdvs/${rdvId}/renvoyer`, { cookie: lenoir })).status, 200);
    assert.strictEqual(outbox.length, n + 1);
  });
  await t('rappel de la veille : envoyé une seule fois, clé exigée', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const demain = D.addDays(D.todayParis(), 1);
    const r0 = await req('POST', '/api/rdvs', { cookie: sylvie, body: { objet: 'Visite chantier', eluIds: [lid], date: demain, heure: '11:00', duree: 60, lieu: 'autre', lieuAutre: 'Rue de l’Hôpital' } });
    assert.strictEqual(r0.status, 200);
    assert.strictEqual((await req('POST', '/cron/rappels')).status, 401);
    const r1 = await req('POST', '/cron/rappels', { headers: { 'x-cron-key': 'cle-cron' } });
    const r2 = await req('POST', '/cron/rappels', { headers: { 'x-cron-key': 'cle-cron' } });
    assert.strictEqual(r1.data.envoyes, 1); assert.strictEqual(r2.data.envoyes, 0);
    assert.match(outbox[outbox.length - 1].html, /Visite chantier/);
  });
  console.log('Abonnement d’agenda');
  let abo;
  await t('abonnement : adresse personnelle ; calendrier publié avec le rendez-vous, sans participants', async () => {
    const a = (await req('GET', '/api/moi/abonnement', { cookie: lenoir })).data;
    assert.match(a.https, /^http:\/\/localhost:3999\/abonnement\/[\w-]{32}\.ics$/);
    assert.strictEqual(a.webcal, a.https.replace(/^http:/, 'webcal:'));
    assert.ok(a.google.startsWith('https://calendar.google.com/calendar/r?cid=webcal'));
    assert.strictEqual(a.abonne, false);
    assert.strictEqual((await req('GET', '/api/moi/abonnement', { cookie: lenoir })).data.https, a.https, 'adresse stable');
    abo = new URL(a.https).pathname;
    const r = await req('GET', abo);
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/calendar/);
    assert.match(r.data, /METHOD:PUBLISH/); assert.match(r.data, /X-WR-CALNAME:Agenda des élus – Pascal Lenoir/);
    assert.match(r.data, /REFRESH-INTERVAL;VALUE=DURATION:PT60M/);
    assert.match(r.data, new RegExp(`UID:abo-${rdvId}@agenda-elus\\.tonnerre`));
    assert.match(r.data, /LOCATION:Salle du conseil municipal/); assert.match(r.data, /CATEGORIES:Ville/);
    assert.ok(!/ATTENDEE|ORGANIZER|METHOD:REQUEST/.test(r.data), 'pas d’invitation dans un abonnement');
    assert.ok(r.data.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  });
  await t('abonnement : lecture tracée (agenda reconnu), visible de l’administrateur sans l’adresse secrète', async () => {
    await req('GET', abo, { headers: { 'User-Agent': 'Google-Calendar-Importer' } });
    const brut = (await req('GET', '/api/users', { cookie: xavier })).data;
    const l = brut.users.find((u) => u.nom === 'Lenoir');
    assert.strictEqual(l.abonnement.abonne, true); assert.strictEqual(l.abonnement.client, 'Google Agenda');
    assert.ok(!JSON.stringify(brut).includes(abo.slice(13, -4)), 'adresse secrète jamais exposée');
    assert.strictEqual((await req('GET', '/api/moi', { cookie: lenoir })).data.user.abonnement.abonne, true);
  });
  await t('abonnement : réservé aux élus ; adresse inconnue refusée', async () => {
    assert.strictEqual((await req('GET', '/api/moi/abonnement', { cookie: sylvie })).status, 403);
    assert.strictEqual((await req('GET', '/abonnement/inconnu-inconnu-inconnu-inconnu.ics')).status, 404);
    assert.strictEqual((await req('GET', '/abonnement/court.ics')).status, 404);
  });
  await t('abonnement : changer d’adresse coupe l’ancienne', async () => {
    const n = (await req('POST', '/api/moi/abonnement/renouveler', { cookie: lenoir })).data;
    assert.notStrictEqual(new URL(n.https).pathname, abo);
    assert.strictEqual(n.abonne, false);
    assert.strictEqual((await req('GET', abo)).status, 404);
    abo = new URL(n.https).pathname;
    assert.strictEqual((await req('GET', abo)).status, 200);
  });
  await t('annuler : CANCEL à l’élu, SEQUENCE incrémentée', async () => {
    const n = outbox.length;
    const r = await req('DELETE', '/api/rdvs/' + rdvId, { cookie: sylvie });
    assert.strictEqual(r.status, 200);
    assert.match(outbox[n].ics.content, /METHOD:CANCEL/); assert.match(outbox[n].ics.content, /SEQUENCE:3/);
    assert.match(outbox[n].ics.content, /STATUS:CANCELLED/);
    assert.strictEqual((await req('DELETE', '/api/rdvs/' + rdvId, { cookie: sylvie })).status, 404);
  });
  await t('abonnement : le rendez-vous annulé disparaît de l’agenda abonné', async () => {
    const r = await req('GET', abo);
    assert.strictEqual(r.status, 200); assert.ok(!r.data.includes(rdvId));
  });

  console.log('Administration');
  await t('créer un utilisateur, le passer administrateur, protéger le dernier admin', async () => {
    const c = await req('POST', '/api/users', { cookie: xavier, body: { civilite: 'Madame', prenom: 'Test', nom: 'Nouvelle', email: 'test.nouvelle@exemple.fr', role: 'elu', mandats: { ville: 'Conseillère déléguée – Test' }, envoyerLien: true } });
    assert.strictEqual(c.status, 200);
    assert.strictEqual((await req('POST', '/api/users', { cookie: xavier, body: { prenom: 'Bis', nom: 'X', email: 'test.nouvelle@exemple.fr', role: 'elu' } })).status, 409);
    const me = users.find((u) => u.nom === 'Guinot').id;
    assert.strictEqual((await req('PATCH', '/api/users/' + me, { cookie: xavier, body: { role: 'elu' } })).status, 400);
    const sid = users.find((u) => u.nom === 'Galand').id;
    assert.strictEqual((await req('PATCH', '/api/users/' + sid, { cookie: xavier, body: { role: 'admin' } })).status, 200);
    assert.strictEqual((await req('GET', '/api/planning', { cookie: sylvie })).status, 401, 'session coupée au changement de rôle');
    sylvie = await connexion('secretariat@mairie-tonnerre.fr');
    assert.strictEqual((await req('GET', '/api/users', { cookie: sylvie })).status, 200);
    assert.strictEqual((await req('PATCH', '/api/users/' + me, { cookie: xavier, body: { role: 'secretariat' } })).status, 200, 'il reste Sylvie');
    await req('PATCH', '/api/users/' + me, { cookie: sylvie, body: { role: 'admin' } });
    xavier = await connexion('dircab-tonnerre@mairie-tonnerre.fr');
    await req('PATCH', '/api/users/' + sid, { cookie: xavier, body: { role: 'secretariat' } });
    sylvie = await connexion('secretariat@mairie-tonnerre.fr');
  });
  await t('désactiver un compte coupe sa session', async () => {
    const oid = users.find((u) => u.nom === 'Orgel').id;
    orgel = await connexion('e.orgel@mairie-tonnerre.fr');
    await req('PATCH', '/api/users/' + oid, { cookie: xavier, body: { actif: false } });
    assert.strictEqual((await req('GET', '/api/moi', { cookie: orgel })).status, 401);
    await req('PATCH', '/api/users/' + oid, { cookie: xavier, body: { actif: true } });
  });

  console.log('Ville et CCLTB');
  let cecile, rdvC;
  await t('migration jouée une seule fois', async () => {
    assert.strictEqual(await require('../lib/seed').migrer(), 0);
  });
  await t('Cécile voit les 9 VP dans l’ordre du bureau, Sylvie les 16 élus Ville', async () => {
    cecile = await connexion('contact@ccltb.fr');
    const pc = (await req('GET', '/api/planning', { cookie: cecile })).data;
    assert.deepStrictEqual(pc.espaces, ['ccltb']);
    assert.deepStrictEqual(pc.elus.map((e) => e.nom.split(' ').pop()), ['Durand', 'Mansanti', 'Lacroix', 'Varailles', 'Ferrari', 'Orgel', 'Delagneau', 'Giotopoulou-David', 'Lenoir']);
    const ps = (await req('GET', '/api/planning?espace=ccltb', { cookie: sylvie })).data;
    assert.deepStrictEqual(ps.espaces, ['ville'], 'Sylvie ne peut pas basculer sur la CCLTB');
    assert.strictEqual(ps.elus.length, 17, '16 élus + la fiche créée au test précédent');
    const px = (await req('GET', '/api/planning?espace=tous', { cookie: xavier })).data;
    assert.strictEqual(px.elus.length, 24);
  });
  await t('le VP peut se connecter avec son adresse CCLTB', async () => {
    const ck = await connexion('pascal.lenoir@ccltb.fr');
    assert.strictEqual((await req('GET', '/api/moi', { cookie: ck })).data.user.nom, 'Lenoir');
  });
  await t('Cécile cale un rendez-vous CCLTB : expéditeur, signature, organisateur et lieu CCLTB', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const n = outbox.length;
    const r = await req('POST', '/api/rdvs', { cookie: cecile, body: { espace: 'ccltb', objet: 'Bureau des VP', eluIds: [lid], date: D.addDays(lundiProchain, 2), heure: '14:00', duree: 90, lieu: 'gamay' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    rdvC = r.data.rdv.id;
    const m = outbox[n];
    assert.strictEqual(m.from.email, 'dircab@ccltb.fr');
    assert.match(m.html, /Le Cabinet du Président<br>Le Tonnerrois en Bourgogne \(CCLTB\)/);
    assert.match(m.html, /#1E61AF/);
    assert.match(m.ics.content, /ORGANIZER;CN=Cabinet du Président – CCLTB:mailto:dircab@ccltb.fr/);
    assert.match(m.ics.content, /LOCATION:Salle Gamay – CCLTB/);
  });
  await t('Cécile : pas de rendez-vous Ville, pas d’élu sans mandat CCLTB, pas de salle de la Mairie', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id, iid = users.find((u) => u.nom === 'Ippolito').id;
    const base = { objet: 'X', date: D.addDays(lundiProchain, 2), heure: '17:00', duree: 30 };
    assert.strictEqual((await req('POST', '/api/rdvs', { cookie: cecile, body: { ...base, espace: 'ville', eluIds: [lid], lieu: 'reunion' } })).status, 403);
    const r2 = await req('POST', '/api/rdvs', { cookie: cecile, body: { ...base, espace: 'ccltb', eluIds: [iid], lieu: 'gamay' } });
    assert.strictEqual(r2.status, 400); assert.match(r2.data.error, /mandat CCLTB/);
    assert.strictEqual((await req('POST', '/api/rdvs', { cookie: cecile, body: { ...base, espace: 'ccltb', eluIds: [lid], lieu: 'reunion' } })).status, 400);
  });
  await t('Sylvie voit « Occupé – CCLTB » sans le détail, et le conflit est signalé', async () => {
    const lid = users.find((u) => u.nom === 'Lenoir').id;
    const p = (await req('GET', `/api/planning?semaine=${lundiProchain}`, { cookie: sylvie })).data;
    const chip = p.elus.find((e) => e.id === lid).jours[2].rdvs[0];
    assert.deepStrictEqual(chip, { heure: '14:00', objet: 'Occupé – CCLTB', espace: 'ccltb', occupe: true });
    const v = (await req('POST', '/api/verifier', { cookie: sylvie, body: { eluIds: [lid], date: D.addDays(lundiProchain, 2), heure: '15:00', duree: 60 } })).data;
    assert.strictEqual(v.alertes[0].niveau, 'alerte'); assert.match(v.alertes[0].texte, /occupé – CCLTB/); assert.doesNotMatch(v.alertes[0].texte, /Bureau des VP/);
    assert.strictEqual((await req('GET', '/api/rdvs/' + rdvC, { cookie: sylvie })).status, 404);
    assert.strictEqual((await req('DELETE', '/api/rdvs/' + rdvC, { cookie: sylvie })).status, 404);
    assert.ok(!(await req('GET', '/api/rdvs', { cookie: sylvie })).data.rdvs.some((r) => r.id === rdvC));
    const cr = (await req('POST', '/api/creneaux', { cookie: sylvie, body: { eluIds: [lid], semaine: lundiProchain, duree: 60 } })).data.creneaux;
    assert.ok(!cr.some((c) => c.date === D.addDays(lundiProchain, 2) && c.debut <= '14:00' && c.fin > '14:00'), 'le créneau occupé n’est pas proposé');
  });
  await t('vous voyez tout ; l’élu voit ses rendez-vous des deux collectivités', async () => {
    const px = (await req('GET', `/api/planning?semaine=${lundiProchain}&espace=tous`, { cookie: xavier })).data;
    assert.strictEqual(px.elus.find((e) => e.nom === 'Pascal Lenoir').jours[2].rdvs[0].objet, 'Bureau des VP');
    assert.ok((await req('GET', '/api/rdvs?espace=ccltb', { cookie: xavier })).data.rdvs.every((r) => r.espace === 'ccltb'));
    const mes = (await req('GET', '/api/moi/rdvs', { cookie: lenoir })).data.rdvs;
    assert.ok(mes.some((r) => r.espace === 'ccltb' && r.objet === 'Bureau des VP'));
    const ab = (await req('GET', '/api/moi/abonnement', { cookie: lenoir })).data;
    const cal = (await req('GET', new URL(ab.https).pathname)).data;
    assert.match(cal, /SUMMARY:Bureau des VP/); assert.match(cal, /CATEGORIES:CCLTB/);
  });
  await t('fiches : mandat obligatoire pour un élu, mandats modifiables, secrétariat rattaché', async () => {
    assert.strictEqual((await req('POST', '/api/users', { cookie: xavier, body: { prenom: 'A', nom: 'B', email: 'a.b@ccltb.fr', role: 'elu', mandats: { ville: '', ccltb: '' } } })).status, 400);
    const c = await req('POST', '/api/users', { cookie: xavier, body: { prenom: 'Nouveau', nom: 'VP', email: 'nouveau.vp@ccltb.fr', role: 'elu', mandats: { ccltb: '10e vice-président – Test' } } });
    assert.deepStrictEqual(Object.keys(c.data.user.mandats), ['ccltb']);
    const s2 = await req('POST', '/api/users', { cookie: xavier, body: { prenom: 'Aide', nom: 'CCLTB', email: 'aide@ccltb.fr', role: 'secretariat', espace: 'ccltb' } });
    assert.deepStrictEqual(s2.data.user.espaces, ['ccltb']);
    const durand = users.find((u) => u.nom === 'Durand');
    const p = await req('PATCH', '/api/users/' + durand.id, { cookie: xavier, body: { mandats: { ville: '', ccltb: '1er vice-président – Environnement (modifié)' } } });
    assert.strictEqual(p.data.user.mandats.ccltb.ordre, 1, 'le rang est conservé');
    assert.strictEqual((await req('PATCH', '/api/users/' + durand.id, { cookie: xavier, body: { alias: 'p.lenoir@mairie-tonnerre.fr' } })).status, 409);
  });
  await t('le portail retrouve un élu par son adresse CCLTB', async () => {
    const l = (await req('GET', '/sso/api/lookup?email=emilie.orgel@ccltb.fr', { headers: { authorization: 'Bearer cle-connecteur' } })).data;
    assert.strictEqual(l.found, true); assert.strictEqual(l.account.email, 'e.orgel@mairie-tonnerre.fr');
  });

  console.log('Portail Tonnerre');
  await t('ping, recherche et liste avec la clé ; refus sans elle', async () => {
    const H = { authorization: 'Bearer cle-connecteur' };
    assert.strictEqual((await req('GET', '/sso/api/ping')).status, 401);
    assert.strictEqual((await req('GET', '/sso/api/ping', { headers: H })).data.ok, true);
    const l = (await req('GET', '/sso/api/lookup?email=p.lenoir@mairie-tonnerre.fr', { headers: H })).data;
    assert.strictEqual(l.found, true); assert.strictEqual(l.account.role, 'Élu');
    assert.ok((await req('GET', '/sso/api/users', { headers: H })).data.users.length >= 18);
  });
  await t('connexion depuis le portail : session ouverte, jeton à usage unique', async () => {
    const tok = jeton({ email: 'p.lenoir@mairie-tonnerre.fr', role: 'Élu', name: 'Pascal Lenoir' });
    const r = await req('GET', `/sso/login?token=${tok}&barre=abc`);
    assert.strictEqual(r.status, 302); assert.match(r.headers.get('location'), /portail_barre=abc/);
    const ck = r.headers.get('set-cookie').split(';')[0];
    assert.strictEqual((await req('GET', '/api/moi', { cookie: ck })).data.user.nom, 'Lenoir');
    assert.strictEqual((await req('GET', `/sso/login?token=${tok}`)).status, 401);
    assert.strictEqual((await req('GET', '/sso/login?token=faux')).status, 401);
  });
  await t('accès retiré par le portail : compte désactivé, puis rouvert ; jamais de doublon', async () => {
    const H = { authorization: 'Bearer cle-connecteur', 'Content-Type': 'application/json' };
    await fetch(base + '/sso/api/role', { method: 'POST', headers: H, body: JSON.stringify({ email: 'g.roy@mairie-tonnerre.fr', role: null }) });
    let roy = (await req('GET', '/api/users', { cookie: xavier })).data.users.find((u) => u.email === 'g.roy@mairie-tonnerre.fr');
    assert.strictEqual(roy.actif, false);
    const r = await req('GET', `/sso/login?token=${jeton({ email: 'g.roy@mairie-tonnerre.fr', role: 'Élu' })}`);
    assert.strictEqual(r.status, 302);
    const tous = (await req('GET', '/api/users', { cookie: xavier })).data.users.filter((u) => u.email === 'g.roy@mairie-tonnerre.fr');
    assert.strictEqual(tous.length, 1); assert.strictEqual(tous[0].actif, true);
    // désactivé par un administrateur de l'appli : le portail ne le rouvre pas
    const oid = users.find((u) => u.nom === 'Orgel').id;
    await req('PATCH', '/api/users/' + oid, { cookie: xavier, body: { actif: false } });
    assert.strictEqual((await req('GET', `/sso/login?token=${jeton({ email: 'e.orgel@mairie-tonnerre.fr', role: 'Élu' })}`)).status, 403);
    assert.strictEqual((await req('GET', '/api/users', { cookie: xavier })).data.users.filter((u) => u.email === 'e.orgel@mairie-tonnerre.fr').length, 1);
  });
  await t('page servie avec la barre du portail', async () => {
    const r = await req('GET', '/');
    assert.match(r.data, /https:\/\/portail\.test\/barre\.js" data-app="agenda"/);
  });

  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${ok} tests réussis${process.exitCode ? ' – des tests ont ÉCHOUÉ' : ''}.`);
})().catch((e) => { console.error(e); process.exit(1); });
