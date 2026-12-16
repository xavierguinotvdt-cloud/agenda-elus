'use strict';
/**
 * Connecteur Portail Tonnerre — à copier dans chaque application Node.js.
 * Aucune dépendance. Fonctionne avec Express (middleware) ou un serveur http natif.
 *
 *   const portail = require('./portail-connecteur')({ ...options, voir README });
 *   app.use(portail.middleware);                       // Express
 *   if (await portail.handle(req, res)) return;        // serveur http natif
 *
 * Routes :
 *   GET  /sso/login        ouverture de session depuis le portail (jeton signé RS256, 90 s, usage unique)
 *   GET  /sso/logout       déconnexion demandée par le portail
 *   GET  /sso/api/ping     test du branchement             (clé du connecteur)
 *   GET  /sso/api/lookup   recherche d'une adresse e-mail  (clé du connecteur)
 *   GET  /sso/api/users    liste des comptes               (clé du connecteur)
 *   POST /sso/api/role     attribution / retrait d'un rôle (clé du connecteur)
 */
const crypto = require('crypto');

function b64urlJson(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

/** Vérifie un jeton RS256 émis par le portail. */
function verifierJeton(token, publicKey, { audience, issuer }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('jeton mal formé');
  const header = b64urlJson(parts[0]);
  if (header.alg !== 'RS256') throw new Error('algorithme refusé');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), publicKey, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('signature invalide');
  const p = b64urlJson(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!p.exp || p.exp < now - 5) throw new Error('jeton expiré');
  if (p.aud !== audience) throw new Error('jeton destiné à une autre appli');
  if (p.iss !== issuer) throw new Error('émetteur inconnu');
  return p;
}

function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > 50000) { reject(new Error('corps trop volumineux')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function send(res, status, body, type) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', type || 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(data);
}
function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

module.exports = function portailConnecteur(options) {
  const o = {
    portalUrl: (process.env.PORTAIL_URL || '').replace(/\/$/, ''),
    appId: process.env.PORTAIL_APP_ID,
    secret: process.env.PORTAIL_CLE_CONNECTEUR,
    publicKey: (process.env.PORTAIL_CLE_PUBLIQUE || '').replace(/\\n/g, '\n') || null,
    prefix: '/sso', // à changer si l'appli réserve déjà cette adresse (ex. « /api/sso » derrière un service worker)
    ...options
  };
  const P = String(o.prefix).replace(/\/$/, '');
  const actif = !!(o.portalUrl && o.appId && o.secret);
  if (!actif) console.warn('[portail] connecteur inactif : variables PORTAIL_URL, PORTAIL_APP_ID ou PORTAIL_CLE_CONNECTEUR absentes');
  for (const k of ['findUser', 'login']) if (!o[k]) throw new Error(`[portail] option « ${k} » manquante`);

  let keyPromise = null;
  function cle() {
    if (o.publicKey) return Promise.resolve(o.publicKey);
    if (!keyPromise) {
      keyPromise = fetch(o.portalUrl + '/sso/cle-publique.pem')
        .then((r) => { if (!r.ok) throw new Error('clé publique indisponible'); return r.text(); })
        .then((k) => (o.publicKey = k))
        .catch((e) => { keyPromise = null; throw e; });
    }
    return keyPromise;
  }

  const vus = new Map();
  function dejaVu(nonce) {
    const now = Date.now();
    for (const [k, t] of vus) if (now - t > 5 * 60000) vus.delete(k);
    if (vus.has(nonce)) return true;
    vus.set(nonce, now);
    return false;
  }

  const toAccount = o.toAccount || ((u) => u);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const page = (titre, texte) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title></head>
<body style="font-family:system-ui,sans-serif;background:#F6F3F1;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0">
<main style="background:#fff;border-radius:16px;padding:32px;max-width:440px;text-align:center"><h1 style="font-size:22px">${esc(titre)}</h1><p>${esc(texte)}</p>
<p><a href="${esc(o.portalUrl)}/accueil" style="color:#94243A;font-weight:bold">Retour au Portail Tonnerre</a></p></main></body></html>`;
  const html = (res, status, t, x) => send(res, status, page(t, x), 'text/html; charset=utf-8');

  function autorise(req) {
    const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
    const expected = Buffer.from(String(o.secret || ''));
    return expected.length > 0 && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  /** Traite les adresses /sso/… ; renvoie true si la requête a été traitée. */
  async function handle(req, res) {
    const url = new URL(req.originalUrl || req.url, 'http://local');
    const p = url.pathname;
    if (!p.startsWith(P + '/')) return false;
    if (!actif) { html(res, 503, 'Connexion par le portail indisponible', 'Le connecteur n’est pas encore configuré.'); return true; }
    const q = url.searchParams;

    if (req.method === 'GET' && p === P + '/login') {
      let claims;
      try {
        claims = verifierJeton(q.get('token'), await cle(), { audience: o.appId, issuer: o.portalUrl });
      } catch {
        html(res, 401, 'Lien expiré', 'Rouvrez l’application depuis le portail.');
        return true;
      }
      if (!claims.nonce || dejaVu(claims.nonce)) { html(res, 401, 'Lien déjà utilisé', 'Rouvrez l’application depuis le portail.'); return true; }
      if (!claims.role) { html(res, 403, 'Accès non ouvert', 'Vous n’avez pas accès à cette application.'); return true; }
      const emails = (claims.emails && claims.emails.length ? claims.emails : [claims.email]).map((e) => String(e).toLowerCase());
      let user = await o.findUser(emails, claims);
      if (!user && o.createUser) user = await o.createUser(claims);
      else if (user && o.updateUser) user = (await o.updateUser(user, claims)) || user;
      if (!user) { html(res, 403, 'Compte introuvable', 'Aucun compte actif ne correspond à votre adresse dans cette application. Demandez au cabinet de vous en ouvrir un.'); return true; }
      const next = q.get('next') && q.get('next').startsWith('/') && !q.get('next').startsWith('//') ? q.get('next') : null;
      const result = await o.login(req, res, user, claims, { barre: q.get('barre') || '', next });
      if (res.writableEnded || res.headersSent) return true;
      const target = new URL((result && result.redirect) || next || o.homePath || '/', 'http://local');
      if (q.get('barre')) target.searchParams.set('portail_barre', q.get('barre'));
      redirect(res, target.pathname + target.search + target.hash);
      return true;
    }

    if (req.method === 'GET' && p === P + '/logout') {
      const n = String(q.get('next') || '');
      const next = n.startsWith(o.portalUrl + '/') ? n : o.portalUrl + '/?au-revoir=1';
      if (o.logout) await o.logout(req, res, next);
      if (!res.writableEnded && !res.headersSent) redirect(res, next);
      return true;
    }

    if (p.startsWith(P + '/api/')) {
      if (!autorise(req)) { send(res, 401, { error: 'clé refusée' }); return true; }
      if (req.method === 'GET' && p === P + '/api/ping') {
        send(res, 200, { ok: true, appId: o.appId, features: { lookup: true, users: !!o.listUsers, role: !!o.setRole } });
        return true;
      }
      if (req.method === 'GET' && p === P + '/api/lookup') {
        const email = String(q.get('email') || '').trim().toLowerCase();
        const u = email ? await o.findUser([email], null) : null;
        send(res, 200, u ? { found: true, account: toAccount(u) } : { found: false });
        return true;
      }
      if (req.method === 'GET' && p === P + '/api/users') {
        send(res, 200, { users: o.listUsers ? (await o.listUsers()).map(toAccount) : [] });
        return true;
      }
      if (req.method === 'POST' && p === P + '/api/role') {
        const b = await readJson(req);
        if (o.setRole) {
          await o.setRole({
            email: String(b.email || '').toLowerCase(),
            emails: (b.emails || []).map((e) => String(e).toLowerCase()),
            name: b.name || '',
            role: b.role || null // null = plus d'accès : désactiver le compte
          });
        }
        send(res, 200, { ok: true });
        return true;
      }
    }
    send(res, 404, { error: 'introuvable' });
    return true;
  }

  async function safeHandle(req, res) {
    try { return await handle(req, res); } catch (e) {
      console.error('[portail]', e);
      if (!res.headersSent) send(res, 500, { error: 'erreur du connecteur' });
      return true;
    }
  }

  return {
    handle: safeHandle,
    middleware: (req, res, next) => { safeHandle(req, res).then((done) => { if (!done) next(); }, next); }
  };
};

module.exports.verifierJeton = verifierJeton;
