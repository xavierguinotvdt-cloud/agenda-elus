'use strict';
/**
 * Premières fiches, d'après l'organigramme politique 2026 (version du 26/05/2026) :
 * les 8 adjoints et les 8 délégués. Adresses au format initiale du prénom.nom@mairie-tonnerre.fr,
 * à vérifier dans « Utilisateurs » (les noms composés en particulier).
 * Créées au tout premier démarrage seulement ; l'extension CCLTB passe par migrer().
 */
const { db, newId } = require('./db');

const E = (civilite, prenom, nom, email, fonction, rattachement) => ({ civilite, prenom, nom, email, fonction, rattachement, role: 'elu' });

const ELUS = [
  E('Monsieur', 'Pascal', 'Lenoir', 'p.lenoir@mairie-tonnerre.fr', '1er adjoint – Finances, ressources humaines, organisation des services publics'),
  E('Madame', 'Emilie', 'Orgel', 'e.orgel@mairie-tonnerre.fr', '2e adjointe – Urbanisme, travaux, sport'),
  E('Monsieur', 'Lucas', 'Ippolito', 'l.ippolito@mairie-tonnerre.fr', '3e adjoint – Attractivité, affaires culturelles et patrimoine, communication'),
  E('Madame', 'Anne-Sophie', 'Hamon', 'as.hamon@mairie-tonnerre.fr', '4e adjointe – Solidarités, lutte contre les discriminations'),
  E('Monsieur', 'Thomas', 'Droulez', 't.droulez@mairie-tonnerre.fr', '5e adjoint – Prévention et sécurité, salubrité, lutte contre les risques naturels'),
  E('Madame', 'Sylviane', 'Toulon', 's.toulon@mairie-tonnerre.fr', '6e adjointe – Vie associative, expositions artistiques'),
  E('Monsieur', 'Benoît', 'Chaisy', 'b.chaisy@mairie-tonnerre.fr', '7e adjoint – Transition écologique et développement durable, démocratie participative'),
  E('Madame', 'Chantal', 'Prieur', 'c.prieur@mairie-tonnerre.fr', '8e adjointe – Commerces de centre-ville, équipements touristiques'),
  E('Madame', 'Marie-Laure', 'Boizot', 'ml.boizot@mairie-tonnerre.fr', 'Déléguée rattachée au Maire – Population, accueil des nouveaux habitants', 'Maire'),
  E('Monsieur', 'Nicolas', 'Noël', 'n.noel@mairie-tonnerre.fr', 'Délégué – Travaux, cadre de vie', 'Emilie Orgel'),
  E('Monsieur', 'Guy', 'Roy', 'g.roy@mairie-tonnerre.fr', 'Délégué – Évènements sportifs', 'Emilie Orgel'),
  E('Monsieur', 'Gilles', 'Barjou', 'g.barjou@mairie-tonnerre.fr', 'Délégué – Numérique, ville connectée', 'Lucas Ippolito'),
  E('Madame', 'Gaëlle', 'Benoit', 'g.benoit@mairie-tonnerre.fr', 'Déléguée – Festivités, jumelages', 'Lucas Ippolito'),
  E('Monsieur', 'Michel', 'Drouville', 'm.drouville@mairie-tonnerre.fr', 'Délégué – Affaires familiales et logement', 'Anne-Sophie Hamon'),
  E('Madame', 'Bahya', 'Bailiche', 'b.bailiche@mairie-tonnerre.fr', 'Déléguée – Association solidaire et familles', 'Anne-Sophie Hamon'),
  E('Madame', 'Jeanine', 'Calcio Gaudino', 'j.calciogaudino@mairie-tonnerre.fr', 'Déléguée – Camping, port', 'Chantal Prieur')
];

const EQUIPE = [
  { civilite: 'Monsieur', prenom: 'Xavier', nom: 'Guinot', email: 'dircab-tonnerre@mairie-tonnerre.fr', fonction: 'Directeur de cabinet', role: 'admin' },
  { civilite: 'Madame', prenom: 'Sylvie', nom: 'Galand', email: 'secretariat@mairie-tonnerre.fr', fonction: 'Cabinet Ville', role: 'secretariat' }
];

async function seed() {
  const users = await db.all('users');
  if (users.length) return 0; // une seule fois, au tout premier démarrage : ensuite, tout se gère dans l'appli
  const known = new Set();
  let n = 0;
  for (const [i, u] of [...EQUIPE, ...ELUS].entries()) {
    if (known.has(u.email)) continue;
    const id = newId();
    await db.set('users', id, {
      ...u, actif: true, ordre: i, agenda: null, emailInvit: u.email, rappelVeille: true, creneaux: {},
      createdAt: new Date().toISOString()
    });
    n++;
  }
  return n;
}

/* ---------------- Extension à la CCLTB (bureau communautaire, site letonnerroisenbourgogne.fr) ---------------- */
const VP = [
  // [rang, civilité, prénom, nom, adresse, délégation, commune] — adresses au format prénom.nom@ccltb.fr
  [1, 'Monsieur', 'Thierry', 'Durand', 'thierry.durand@ccltb.fr', 'Environnement, gestion des déchets, économie circulaire', 'Maire de Cruzy-le-Châtel'],
  [2, 'Monsieur', 'Franck', 'Mansanti', 'franck.mansanti@ccltb.fr', 'Aménagement du territoire, transition écologique et résilience', 'Maire de Flogny-la-Chapelle'],
  [3, 'Madame', 'Audrey', 'Lacroix', 'audrey.lacroix@ccltb.fr', 'Économie agricole, viticole et alimentation locale', 'Maire de Lézinnes'],
  [4, 'Monsieur', 'Dominique', 'Varailles', 'dominique.varailles@ccltb.fr', 'Écoles, accueil périscolaire et accompagnement des familles', 'Maire de Sennevoy-le-Bas'],
  [5, 'Monsieur', 'Benoît', 'Ferrari', 'benoit.ferrari@ccltb.fr', 'Attractivité économique, tourisme, mobilités et rayonnement territorial', 'Adjoint au maire de Tanlay'],
  [6, 'Madame', 'Emilie', 'Orgel', 'emilie.orgel@ccltb.fr', 'Habitats, solidarités territoriales et travaux', 'Adjointe au maire de Tonnerre'],
  [7, 'Monsieur', 'Emmanuel', 'Delagneau', 'emmanuel.delagneau@ccltb.fr', 'Culture, sport et vie associative', 'Maire d’Ancy-le-Franc'],
  [8, 'Madame', 'Athéna', 'Giotopoulou-David', 'athena.giotopoulou-david@ccltb.fr', 'Petite enfance, jeunesse, soutien aux familles et lutte contre les discriminations', 'Maire de Nuits-sur-Armançon'],
  [9, 'Monsieur', 'Pascal', 'Lenoir', 'pascal.lenoir@ccltb.fr', 'Fonctions supports (finances, ressources humaines), mutualisations, ingénierie aux communes et santé', 'Adjoint au maire de Tonnerre']
];
const rangVP = (n, civ) => `${n === 1 ? '1er' : n + 'e'} vice-président${civ === 'Madame' ? 'e' : ''}`;
// Élus déjà présents côté Ville, reconnus par leur adresse Mairie
const DEJA_VILLE = { 'emilie.orgel@ccltb.fr': 'e.orgel@mairie-tonnerre.fr', 'pascal.lenoir@ccltb.fr': 'p.lenoir@mairie-tonnerre.fr' };
const CECILE = { civilite: 'Madame', prenom: 'Cécile', nom: 'Nony', email: 'contact@ccltb.fr', fonction: 'Cabinet CCLTB', role: 'secretariat', espace: 'ccltb' };

/** Migrations, chacune une seule fois (marquées dans config/migrations). */
async function migrer() {
  const fait = (await db.get('config', 'migrations')) || {};
  if (fait.ccltb1) return 0;
  const users = await db.all('users');
  let n = 0;
  // 1. Les élus existants reçoivent leur mandat Ville explicite ; le secrétariat existant est rattaché à la Ville.
  for (const u of users) {
    if (u.role === 'elu' && !u.mandats) await db.set('users', u.id, { ...u, mandats: { ville: { fonction: u.fonction || '', rattachement: u.rattachement || '', ordre: u.ordre ?? 999 } } });
    if (u.role === 'secretariat' && !u.espace) await db.set('users', u.id, { ...u, espace: 'ville' });
  }
  // 2. Les vice-présidents : mandat CCLTB ajouté à la fiche existante, ou nouvelle fiche.
  for (const [rang, civilite, prenom, nom, email, delegation, commune] of VP) {
    const ccltb = { fonction: `${rangVP(rang, civilite)} – ${delegation}`, rattachement: commune, ordre: rang };
    const tous = await db.all('users');
    const existant = tous.find((u) => u.email === DEJA_VILLE[email]) || tous.find((u) => u.email === email);
    if (existant) {
      const alias = [...new Set([...(existant.alias || []), email])].filter((a) => a !== existant.email);
      await db.set('users', existant.id, { ...existant, mandats: { ...(existant.mandats || {}), ccltb }, alias });
    } else {
      await db.set('users', newId(), { civilite, prenom, nom, email, emailInvit: email, fonction: ccltb.fonction, role: 'elu', actif: true, agenda: null,
        rappelVeille: true, creneaux: {}, mandats: { ccltb }, ordre: 600 + rang, createdAt: new Date().toISOString() });
    }
    n++;
  }
  // 3. Cécile Nony, secrétariat CCLTB.
  if (!(await db.all('users')).some((u) => u.email === CECILE.email)) {
    await db.set('users', newId(), { ...CECILE, actif: true, emailInvit: CECILE.email, agenda: null, rappelVeille: true, creneaux: {}, ordre: 2, createdAt: new Date().toISOString() });
    n++;
  }
  await db.set('config', 'migrations', { ...fait, ccltb1: new Date().toISOString() });
  return n;
}

module.exports = { seed, migrer, ELUS, EQUIPE, VP };
