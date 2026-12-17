'use strict';
/* Contenu des courriels envoyés aux élus, adapté à l'agenda qu'ils ont déclaré. */
const D = require('./dates');
const ICS = require('./ics');
const E = require('./espaces');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

const CONSIGNES = {
  outlook: {
    titre: 'Ajoutez-le à votre agenda Outlook',
    texte: 'Cliquez sur « Accepter » dans le bandeau de l’invitation, ou ouvrez la pièce jointe « invitation.ics » puis « Accepter » : le rendez-vous entre dans votre agenda. Vous utilisez Outlook sur le web (Microsoft 365) ? Le bouton ci-dessous fonctionne aussi.',
    bouton: 'Ajouter à Outlook (web)', lien: 'outlook'
  },
  google: {
    titre: 'Ajoutez-le à Google Agenda',
    texte: 'Cliquez sur « Oui » dans la carte d’invitation de Gmail, ou sur le bouton ci-dessous : Google Agenda s’ouvre avec le rendez-vous déjà rempli, il suffit d’enregistrer.',
    bouton: 'Ajouter à Google Agenda', lien: 'google'
  },
  apple: {
    titre: 'Ajoutez-le au Calendrier de votre iPhone ou de votre Mac',
    texte: 'Dans l’app Mail, touchez l’invitation jointe puis « Ajouter au calendrier ». Sur Mac, double-cliquez sur la pièce jointe « invitation.ics ».',
    bouton: '', lien: ''
  },
  autre: {
    titre: 'Notez ce rendez-vous',
    texte: 'Tous les détails figurent ci-dessus. Le fichier joint « invitation.ics » peut être importé dans la plupart des agendas numériques.',
    bouton: '', lien: ''
  }
};

function layout(titre, corps, espace) {
  const e = E.de(espace);
  const img = e.logoRond
    ? `<img src="${appUrl()}${e.logo}" width="40" height="40" alt="" style="vertical-align:middle;border-radius:50%;border:2px solid #FFFFFF;margin-right:12px">`
    : `<img src="${appUrl()}${e.logo}" height="40" alt="" style="vertical-align:middle;background:#FFFFFF;border-radius:6px;padding:3px;margin-right:12px">`;
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#F6F3F1;font-family:Arial,Helvetica,sans-serif;color:#1B2430">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:12px;overflow:hidden">
<tr><td style="background:${e.couleur};padding:18px 24px;color:#FFFFFF;font-size:18px;font-weight:bold">${img}${esc(titre)}</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.55;text-align:justify">${corps}
<p style="margin:24px 0 0">${esc(e.cabinet)}<br>${esc(e.nom)}</p></td></tr></table></td></tr></table></body></html>`;
}

const ligne = (k, v, barre) => `<tr><td style="padding:9px 12px;background:#FAF7F5;font-weight:bold;width:140px;border-bottom:1px solid #EFEAE7">${esc(k)}</td>
<td style="padding:9px 12px;border-bottom:1px solid #EFEAE7;${barre ? 'text-decoration:line-through;' : ''}">${v}</td></tr>`;
const bouton = (href, label, couleur = '#94243A') => `<p style="margin:14px 0 0"><a href="${esc(href)}" style="background:${couleur};color:#FFFFFF;text-decoration:none;font-weight:bold;padding:11px 18px;border-radius:8px;display:inline-block">${esc(label)}</a></p>`;

/**
 * @param {'nouveau'|'modifie'|'annule'} etat
 * @param {object} r     rendez-vous enrichi { objet, debut, duree, lieuTexte, interlocuteurs, note, description, ancienDebut }
 * @param {object} elu   { civilite, nom, agenda }
 * @param {string} icsUrl lien de téléchargement de l'invitation
 */
function rdv(etat, r, elu, icsUrl, nomPiece) {
  const ann = etat === 'annule', mod = etat === 'modifie';
  const titre = ann ? 'Rendez-vous annulé' : mod ? 'Rendez-vous modifié' : 'Nouveau rendez-vous';
  const intro = ann ? 'le rendez-vous ci-dessous est annulé. Il sera retiré de votre agenda.'
    : mod ? 'le rendez-vous ci-dessous a été modifié. Votre agenda sera mis à jour.'
      : 'le cabinet vous a calé le rendez-vous suivant.';
  const quand = D.libelleRdv(r.debut, r.duree) + (mod && r.ancienDebut && r.ancienDebut !== r.debut ? ` (au lieu du ${D.libelleRdv(r.ancienDebut, r.ancienDuree || r.duree)})` : '');
  const c = CONSIGNES[elu.agenda] || CONSIGNES.autre;
  let bloc;
  if (ann) {
    bloc = `<b>Rien à faire</b><br>Si votre agenda ne le retire pas tout seul à l’ouverture de ce courriel, supprimez-le à la main.`;
  } else {
    const href = c.lien === 'google' ? ICS.lienGoogle(r) : c.lien === 'outlook' ? ICS.lienOutlookWeb(r) : '';
    bloc = `<b>${esc(c.titre)}</b><br>${esc(c.texte)}${href ? bouton(href, c.bouton, E.de(r.espace).couleur) : ''}`;
  }
  const corps = `<p style="margin:0 0 14px">${esc(elu.civilite || '')} ${esc(elu.nom)},<br>${intro}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E4DEDA;border-radius:8px;font-size:14px;border-collapse:separate">
${ligne('Objet', esc(r.objet), ann)}${ligne('Date', esc(quand), ann)}${ligne('Lieu', esc(r.lieuTexte), ann)}
${r.interlocuteurs ? ligne('Avec', esc(r.interlocuteurs), ann) : ''}${r.note ? ligne('Note du cabinet', esc(r.note).replace(/\n/g, '<br>')) : ''}
${nomPiece ? ligne('Pièce jointe', esc(nomPiece)) : ''}</table>
<div style="margin:16px 0 0;background:#FFF7E0;border:1px solid #EDBE4A;border-radius:8px;padding:14px 16px;color:#5B4300;font-size:14px;text-align:left">${bloc}</div>
<p style="margin:14px 0 0;font-size:13px;color:#5A6678;text-align:left">Pièce jointe absente ? <a href="${esc(icsUrl)}" style="color:${E.de(r.espace).couleur}">Télécharger ${ann ? 'l’annulation' : 'l’invitation'}</a>.</p>`;
  const prefixe = ann ? 'Annulé : ' : mod ? 'Modifié : ' : 'Rendez-vous : ';
  const [d, t] = r.debut.split('T');
  return { subject: `${prefixe}${r.objet} – ${D.jourLong(d)} à ${D.heure(t)}`, html: layout(titre, corps, r.espace) };
}

function lienConnexion(user, url, espace) {
  return {
    subject: 'Votre lien de connexion à l’Agenda des élus',
    html: layout('Agenda des élus', `<p style="margin:0">${esc(user.civilite || '')} ${esc(user.nom)},</p>
<p>Voici votre lien de connexion à l’Agenda des élus (${esc(espace === 'ccltb' ? 'CCLTB' : 'Ville de Tonnerre')}). Il est valable 30 minutes et ne sert qu’une fois.</p>${bouton(url, 'Ouvrir l’Agenda des élus', E.de(espace).couleur)}
<p style="font-size:13px;color:#5A6678;text-align:left">Vous pouvez aussi passer par le Portail Tonnerre. Vous n’avez rien demandé ? Ignorez ce message.</p>`, espace)
  };
}

function rappel(user, liste, espace) {
  const mixte = new Set(liste.map((r) => r.espace || 'ville')).size > 1;
  const lignes = liste.map((r) => `<li style="margin:0 0 8px"><b>${esc(D.heure(r.debut.slice(11)))}</b> – ${esc(r.objet)}${mixte ? ` (${esc(E.de(r.espace).court)})` : ''}<br><span style="color:#5A6678">${esc(r.lieuTexte)}</span></li>`).join('');
  const d = liste[0].debut.slice(0, 10);
  return {
    subject: `Demain, ${D.jourLong(d)} : ${liste.length} rendez-vous`,
    html: layout('Vos rendez-vous de demain', `<p style="margin:0">${esc(user.civilite || '')} ${esc(user.nom)},</p>
<p>Pour rappel, vos rendez-vous de demain, ${esc(D.jourLong(d))} :</p><ul style="padding-left:18px;text-align:left">${lignes}</ul>`, espace)
  };
}

module.exports = { rdv, lienConnexion, rappel, CONSIGNES };
