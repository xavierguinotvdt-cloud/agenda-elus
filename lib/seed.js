'use strict';
/**
 * Premières fiches, d'après l'organigramme politique 2026 (version du 26/05/2026) :
 * les 8 adjoints et les 8 délégués. Adresses au format initiale du prénom.nom@mairie-tonnerre.fr,
 * à vérifier dans « Utilisateurs » (les noms composés en particulier).
 * N'ajoute que les fiches absentes : relançable sans risque.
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

module.exports = { seed, ELUS, EQUIPE };
