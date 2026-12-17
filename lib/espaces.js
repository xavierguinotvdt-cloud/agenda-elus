'use strict';
/* Les deux collectivités servies par l'agenda : Ville de Tonnerre et CCLTB (Le Tonnerrois en Bourgogne). */

const ESPACES = {
  ville: {
    id: 'ville', court: 'Ville', nom: 'Ville de Tonnerre', cabinet: 'Le Cabinet du Maire', couleur: '#94243A', logo: '/logo.png', logoRond: true,
    from: () => ({ email: process.env.MAIL_FROM || 'secretariat@mairie-tonnerre.fr', name: process.env.MAIL_FROM_NAME || 'Cabinet du Maire – Ville de Tonnerre' }),
    lieux: {
      reunion: 'Salle de réunion – Mairie de Tonnerre',
      cm: 'Salle du conseil municipal – Mairie de Tonnerre'
    },
    lieuxCourts: { reunion: 'Salle de réunion', cm: 'Salle du conseil municipal' }
  },
  ccltb: {
    id: 'ccltb', court: 'CCLTB', nom: 'Le Tonnerrois en Bourgogne (CCLTB)', cabinet: 'Le Cabinet du Président', couleur: '#1E61AF', logo: '/logo-ccltb.png', logoRond: false,
    from: () => ({ email: process.env.MAIL_FROM_CCLTB || 'contact@ccltb.fr', name: process.env.MAIL_FROM_NAME_CCLTB || 'Cabinet du Président – CCLTB' }),
    lieux: {
      'delprat-a': 'Salle Delprat A – CCLTB',
      'delprat-b': 'Salle Delprat B – CCLTB',
      gamay: 'Salle Gamay – CCLTB'
    },
    lieuxCourts: { 'delprat-a': 'Salle Delprat A', 'delprat-b': 'Salle Delprat B', gamay: 'Salle Gamay' }
  }
};
const IDS = Object.keys(ESPACES);
const de = (id) => ESPACES[id] || ESPACES.ville;

/** Mandats d'un élu ; les fiches d'avant la CCLTB n'ont qu'un mandat Ville implicite. */
function mandats(u) {
  if (!u || u.role !== 'elu') return {};
  if (u.mandats && Object.keys(u.mandats).length) return u.mandats;
  return { ville: { fonction: u.fonction || '', rattachement: u.rattachement || '', ordre: u.ordre ?? 999 } };
}
/** Collectivités auxquelles une personne a accès. */
function espacesDe(u) {
  if (!u) return [];
  if (u.role === 'admin') return [...IDS];
  if (u.role === 'secretariat') return [IDS.includes(u.espace) ? u.espace : 'ville'];
  return Object.keys(mandats(u)).filter((k) => IDS.includes(k));
}
/** Version publique (sans fonctions serveur) pour l'interface. */
const publics = () => Object.fromEntries(IDS.map((id) => {
  const e = ESPACES[id];
  return [id, { id, court: e.court, nom: e.nom, couleur: e.couleur, logo: e.logo, logoRond: e.logoRond, lieux: e.lieuxCourts }];
}));

module.exports = { ESPACES, IDS, de, mandats, espacesDe, publics };
