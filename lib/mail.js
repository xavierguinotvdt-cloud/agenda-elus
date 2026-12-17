'use strict';
/**
 * Envoi des courriels par Brevo.
 *  - Avec BREVO_SMTP_USER + BREVO_SMTP_KEY (relais SMTP) : véritable invitation d'agenda dans le corps
 *    du message (boutons Accepter / Refuser dans Outlook, carte d'invitation dans Gmail et Apple Mail).
 *  - Sinon avec BREVO_API_KEY : l'invitation part en pièce jointe .ics (un clic pour l'ajouter).
 *  - Sans rien (développement) : les messages sont gardés en mémoire et affichés dans les journaux.
 */
const FROM = () => ({ email: process.env.MAIL_FROM || 'secretariat@mairie-tonnerre.fr', name: process.env.MAIL_FROM_NAME || 'Cabinet du Maire – Ville de Tonnerre' });
const outbox = [];
let transport = null;

function smtp() {
  if (!process.env.BREVO_SMTP_USER || !process.env.BREVO_SMTP_KEY) return null;
  if (!transport) {
    transport = require('nodemailer').createTransport({
      host: process.env.SMTP_HOST || 'smtp-relay.brevo.com', port: Number(process.env.SMTP_PORT) || 587, secure: false,
      auth: { user: process.env.BREVO_SMTP_USER, pass: process.env.BREVO_SMTP_KEY }
    });
  }
  return transport;
}

/**
 * @param {{to:string, from?:{email:string,name:string}, subject:string, html:string, text?:string, ics?:{method:string, content:string}, pieces?:{name:string, type:string, base64:string}[]}} m
 */
async function send(m) {
  const from = m.from || FROM();
  const pieces = m.pieces || [];
  const t = smtp();
  if (t) {
    await t.sendMail({
      from: `"${from.name}" <${from.email}>`, to: m.to, subject: m.subject, html: m.html, text: m.text,
      icalEvent: m.ics ? { method: m.ics.method, content: m.ics.content, filename: m.ics.method === 'CANCEL' ? 'annulation.ics' : 'invitation.ics' } : undefined,
      attachments: pieces.map((p) => ({ filename: p.name, content: Buffer.from(p.base64, 'base64'), contentType: p.type }))
    });
    return { sent: true, via: 'smtp' };
  }
  if (process.env.BREVO_API_KEY) {
    const attachment = [
      ...(m.ics ? [{ name: m.ics.method === 'CANCEL' ? 'annulation.ics' : 'invitation.ics', content: Buffer.from(m.ics.content).toString('base64') }] : []),
      ...pieces.map((p) => ({ name: p.name, content: p.base64 }))
    ];
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: from, to: [{ email: m.to }], subject: m.subject, htmlContent: m.html, ...(attachment.length ? { attachment } : {}) })
    });
    if (!r.ok) throw new Error('Brevo a refusé l’envoi (' + r.status + ') ' + (await r.text()).slice(0, 200));
    return { sent: true, via: 'api' };
  }
  outbox.push(m);
  console.log(`[courriel non envoyé – aucune clé Brevo] à ${m.to} : ${m.subject}`);
  return { sent: false, via: 'aucun' };
}

module.exports = { send, outbox, FROM };
