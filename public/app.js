'use strict';
/* Agenda des élus – interface (sans dépendance). */
(function () {
  const $ = (s) => document.querySelector(s);
  const vue = $('#vue');
  const S = { user: null, plages: {}, jours: [], aujourdhui: '', portail: '' };

  /* ---------- outils ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    let data = {};
    try { data = await r.json(); } catch { /* vide */ }
    if (r.status === 401 && url !== '/api/lien') { S.user = null; afficherConnexion(); throw new Error(data.error || 'Session expirée'); }
    if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
    return data;
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, 4000);
  }
  const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const mondayOf = (d) => addDays(d, -dow(d));
  const jourCourt = (d) => `${S.jours[dow(d)]} ${Number(d.slice(8))}`;
  const jourMoyen = (d) => `${JOURS[dow(d)]} ${Number(d.slice(8))} ${MOIS[Number(d.slice(5, 7)) - 1]}`;
  const hm = (t) => t.replace(':', 'h').replace(/h00$/, 'h');
  const titre = (t, sous) => h('div', { class: 'titre' }, h('div', { class: 'trait' }), h('h1', {}, t), sous ? h('p', {}, sous) : null);
  const cabinet = () => S.user && ['secretariat', 'admin'].includes(S.user.role);

  /* ---------- navigation ---------- */
  function menu(actif) {
    const liens = cabinet()
      ? [['#/planning', 'Planning'], ['#/rdvs', 'Rendez-vous'], ['#/caler', 'Caler un rendez-vous'], ...(S.user.role === 'admin' ? [['#/utilisateurs', 'Utilisateurs']] : [])]
      : [['#/dispos', 'Mes disponibilités'], ['#/mes-rdv', 'Mes rendez-vous'], ['#/reglage', 'Mon réglage']];
    $('#nav').replaceChildren(...liens.map(([href, t]) => h('a', { href, 'aria-current': href === actif ? 'page' : null }, t)));
    $('#titre-app').textContent = cabinet() ? 'Agenda des élus' : 'Mon agenda d’élu';
    $('#qui').textContent = `${S.user.prenom} ${S.user.nom}`;
    $('#entete').hidden = false;
  }
  $('#btn-deco').addEventListener('click', async () => { await api('POST', '/api/deconnexion'); location.hash = ''; location.reload(); });

  async function router() {
    if (!S.user) return;
    const hash = location.hash || '';
    const [, route, arg] = hash.match(/^#\/([a-z-]+)(?:\/(.+))?/) || [];
    vue.className = 'page';
    try {
      if (!cabinet()) {
        if (!S.user.agenda || route === 'reglage') return vueReglage();
        if (route === 'mes-rdv') return vueMesRdv();
        return vueDispos();
      }
      if (route === 'rdvs') return vueRdvs();
      if (route === 'caler') return vueCaler(arg && arg.startsWith('id=') ? arg.slice(3) : null, arg && !arg.startsWith('id=') ? arg : null);
      if (route === 'utilisateurs' && S.user.role === 'admin') return vueUtilisateurs();
      return vuePlanning(arg);
    } catch (e) { toast(e.message); }
  }
  window.addEventListener('hashchange', router);

  /* ---------- connexion ---------- */
  function afficherConnexion() {
    $('#entete').hidden = true;
    const email = h('input', { type: 'email', id: 'email', autocomplete: 'username', required: true, placeholder: 'initiale.nom@mairie-tonnerre.fr' });
    const msg = h('div', { class: 'alerte bon', hidden: true, role: 'status' });
    if (new URLSearchParams(location.search).get('erreur') === 'lien') { msg.className = 'alerte mauvais'; msg.textContent = 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.'; msg.hidden = false; }
    vue.replaceChildren(h('div', { class: 'connexion' }, h('div', { class: 'carte' },
      h('img', { src: '/logo.png', alt: 'Ville de Tonnerre' }),
      h('h1', { style: 'font-size:24px;font-weight:800' }, 'Agenda des élus'),
      h('p', { class: 'muted', style: 'margin:0' }, 'Ville de Tonnerre'),
      S.portail ? h('a', { class: 'btn', href: `${S.portail}/go/${encodeURIComponent(S.appId)}` }, 'Se connecter avec le Portail Tonnerre') : null,
      h('p', { class: 'muted small', style: 'margin:0' }, S.portail ? 'ou recevez un lien de connexion par courriel :' : 'Recevez un lien de connexion par courriel :'),
      msg,
      h('form', { style: 'display:flex;flex-direction:column;gap:10px', onsubmit: async (e) => {
        e.preventDefault();
        const r = await api('POST', '/api/lien', { email: email.value });
        msg.className = 'alerte bon'; msg.textContent = r.message; msg.hidden = false;
      } }, h('label', { class: 'champ', for: 'email', style: 'text-align:left' }, 'Adresse e-mail', email), h('button', { class: 'btn sec', type: 'submit' }, 'Recevoir le lien'))
    )));
  }

  /* ---------- ÉLU : réglage ---------- */
  const CHOIX = [
    ['outlook', 'Outlook', 'Messagerie de la Mairie, Microsoft 365, Outlook.com, sur ordinateur ou téléphone', 'une invitation Outlook : cliquez sur « Accepter » et le rendez-vous s’ajoute à votre agenda. Un lien « Ajouter à Outlook (web) » est prévu en secours.'],
    ['google', 'Google Agenda', 'Gmail, téléphones Android', 'une invitation et un bouton « Ajouter à Google Agenda » qui ouvre le rendez-vous déjà rempli.'],
    ['apple', 'Apple Calendrier', 'iPhone, iPad, Mac', 'une invitation : touchez-la dans l’app Mail de l’iPhone, puis « Ajouter au calendrier ».'],
    ['autre', 'Autre / pas d’agenda numérique', 'Agenda papier ou autre logiciel', 'un courriel clair avec tous les détails du rendez-vous, et le fichier d’invitation joint si besoin.']
  ];
  function vueReglage() {
    menu('#/reglage');
    vue.classList.add('etroit');
    let choix = S.user.agenda || 'outlook';
    const effet = h('div', { class: 'info' });
    const boutons = CHOIX.map(([id, t, s, e]) => h('button', { type: 'button', 'aria-pressed': String(id === choix), onclick: () => {
      choix = id; boutons.forEach((b, i) => b.setAttribute('aria-pressed', String(CHOIX[i][0] === id))); effet.replaceChildren(h('b', {}, 'Ce que vous recevrez : '), e);
    } }, h('span', { class: 'pt', 'aria-hidden': 'true' }), h('span', {}, h('b', {}, t), h('span', { class: 's' }, s))));
    effet.replaceChildren(h('b', {}, 'Ce que vous recevrez : '), CHOIX.find((c) => c[0] === choix)[3]);
    const email = h('input', { type: 'email', id: 'ei', value: S.user.emailInvit });
    const rappel = h('input', { type: 'checkbox', checked: S.user.rappelVeille });
    const premiere = !S.user.agenda;
    vue.replaceChildren(
      titre(premiere ? `Bienvenue, ${S.user.prenom} ${S.user.nom}` : 'Mon réglage', 'Ces réglages servent à vous envoyer vos rendez-vous dans le bon format, pour qu’ils entrent dans votre agenda en un clic.'),
      h('section', { class: 'carte' }, h('h2', {}, '1. Quel agenda utilisez-vous ?'), h('div', { class: 'choix' }, boutons), effet),
      h('section', { class: 'carte' }, h('h2', {}, '2. À quelle adresse recevoir vos rendez-vous ?'),
        h('label', { class: 'champ', for: 'ei' }, 'Adresse e-mail', email),
        h('p', { class: 'muted small', style: 'margin:0' }, 'Choisissez la boîte reliée à l’agenda indiqué ci-dessus.'),
        h('label', { class: 'case' }, rappel, 'Recevoir un rappel la veille au matin des rendez-vous du lendemain')),
      h('div', { style: 'display:flex;justify-content:flex-end' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
        try {
          const r = await api('PUT', '/api/moi/reglage', { agenda: choix, emailInvit: email.value, rappelVeille: rappel.checked });
          S.user = r.user; toast('Réglage enregistré');
          location.hash = premiere ? '#/dispos' : '#/mes-rdv'; if (!premiere) router();
        } catch (e) { toast(e.message); }
      } }, premiere ? 'Enregistrer et indiquer mes disponibilités →' : 'Enregistrer'))
    );
  }

  /* ---------- ÉLU : disponibilités ---------- */
  async function vueDispos() {
    menu('#/dispos');
    const [p, a] = await Promise.all([api('GET', '/api/moi/ponctuelles'), api('GET', '/api/moi/absences')]);
    const cren = { ...S.user.creneaux };
    const plages = Object.entries(S.plages);
    const sauver = async () => { try { const r = await api('PUT', '/api/moi/creneaux', { creneaux: cren }); S.user = r.user; toast('Créneaux enregistrés'); } catch (e) { toast(e.message); } };
    const grille = h('table', {},
      h('thead', {}, h('tr', {}, h('th', { class: 'l' }), S.jours.map((j) => h('th', {}, j)))),
      h('tbody', {}, plages.map(([k, pl]) => h('tr', {}, h('th', { class: 'l', scope: 'row' }, h('b', {}, pl.label), h('br'), h('span', { class: 'muted small' }, `${hm(pl.debut)} – ${hm(pl.fin)}`)),
        S.jours.map((j, i) => {
          const key = `${i}-${k}`;
          const b = h('button', { type: 'button', class: 'cel', 'aria-pressed': String(!!cren[key]), 'aria-label': `${pl.label} ${j}`, onclick: () => {
            cren[key] = !cren[key]; b.setAttribute('aria-pressed', String(!!cren[key])); b.textContent = cren[key] ? 'Disponible' : '—'; sauver();
          } }, cren[key] ? 'Disponible' : '—');
          return h('td', {}, b);
        })))));
    const liste = (items, rendu, col) => items.length ? items.map((x) => h('div', { class: 'item ' + (col === 'absences' ? 'gris' : 'vert') }, h('span', {}, rendu(x)),
      h('button', { type: 'button', class: 'btn sec petit', 'aria-label': 'Supprimer', onclick: async () => { await api('DELETE', `/api/moi/${col}/${x.id}`); vueDispos(); } }, 'Supprimer')))
      : [h('p', { class: 'muted small', style: 'margin:0' }, 'Aucune pour le moment.')];
    const pd = h('input', { type: 'date', min: S.aujourdhui, id: 'pd' }), p1 = h('input', { type: 'time', id: 'p1', value: '09:00' }), p2 = h('input', { type: 'time', id: 'p2', value: '12:00' });
    const a1 = h('input', { type: 'date', min: S.aujourdhui, id: 'a1' }), a2 = h('input', { type: 'date', min: S.aujourdhui, id: 'a2' }), am = h('input', { type: 'text', id: 'am' });
    vue.replaceChildren(
      titre('Mes disponibilités', 'Le cabinet s’appuie sur ces créneaux pour caler vos rendez-vous. Les autres élus ne les voient pas.'),
      h('section', { class: 'carte' }, h('div', { class: 'ligne-titre' }, h('h2', {}, 'Mes créneaux habituels'), h('span', { class: 'muted small' }, 'Valables chaque semaine · cliquez pour cocher ou décocher, c’est enregistré aussitôt')), h('div', { class: 'grille' }, grille)),
      h('div', { class: 'colonnes' },
        h('section', { class: 'carte', style: 'flex:1 1 420px' }, h('h2', {}, 'Disponibilités ponctuelles'), h('p', { class: 'muted small', style: 'margin:0' }, 'En plus des créneaux habituels.'),
          liste(p.items, (x) => [h('b', {}, jourMoyen(x.date)), ` · ${hm(x.debut)} – ${hm(x.fin)}`], 'ponctuelles'),
          h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'pd' }, 'Jour', pd), h('label', { class: 'champ', for: 'p1' }, 'De', p1), h('label', { class: 'champ', for: 'p2' }, 'À', p2),
            h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('POST', '/api/moi/ponctuelles', { date: pd.value, debut: p1.value, fin: p2.value }); vueDispos(); } catch (e) { toast(e.message); } } }, 'Ajouter'))),
        h('section', { class: 'carte', style: 'flex:1 1 420px' }, h('h2', {}, 'Absences'), h('p', { class: 'muted small', style: 'margin:0' }, 'Congés, déplacements : aucun rendez-vous ne vous sera proposé ces jours-là.'),
          liste(a.items, (x) => [h('b', {}, x.du === x.au ? jourMoyen(x.du) : `Du ${jourMoyen(x.du)} au ${jourMoyen(x.au)}`), x.motif ? ` · ${x.motif}` : ''], 'absences'),
          h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'a1' }, 'Du', a1), h('label', { class: 'champ', for: 'a2' }, 'Au', a2), h('label', { class: 'champ', for: 'am' }, 'Motif (facultatif)', am),
            h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('POST', '/api/moi/absences', { du: a1.value, au: a2.value || a1.value, motif: am.value }); vueDispos(); } catch (e) { toast(e.message); } } }, 'Ajouter'))))
    );
  }

  /* ---------- ÉLU : rendez-vous ---------- */
  async function vueMesRdv() {
    menu('#/mes-rdv');
    const { rdvs } = await api('GET', '/api/moi/rdvs');
    const nomAgenda = { outlook: 'Outlook', google: 'Google Agenda', apple: 'Apple Calendrier', autre: 'courriel' }[S.user.agenda] || 'courriel';
    vue.replaceChildren(titre('Mes rendez-vous à venir', `Calés par le cabinet. Chacun vous est envoyé par courriel (format ${nomAgenda}) à ${S.user.emailInvit}.`),
      ...(rdvs.length ? rdvs.map((r) => carteRdv(r, [h('button', { class: 'btn sec', type: 'button', onclick: async () => { try { toast((await api('POST', `/api/moi/rdvs/${r.id}/renvoyer`)).message); } catch (e) { toast(e.message); } } }, r.statut === 'annule' ? 'Renvoyer l’annulation' : 'Renvoyer l’invitation')]))
        : [h('div', { class: 'carte' }, h('p', { class: 'muted', style: 'margin:0' }, 'Aucun rendez-vous à venir.'))]));
  }
  function carteRdv(r, actions, sousTitre) {
    const d = r.debut.slice(0, 10);
    const badge = r.statut === 'annule' ? h('span', { class: 'badge rouge' }, 'Annulé') : r.modifie ? h('span', { class: 'badge gris' }, 'Modifié') : null;
    return h('article', { class: 'rdv' },
      h('div', { class: 'date' }, h('span', {}, S.jours[dow(d)]), h('b', {}, Number(d.slice(8))), h('span', {}, MOIS[Number(d.slice(5, 7)) - 1])),
      h('div', { class: 'corps' }, h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, h('b', {}, r.objet), badge),
        h('span', {}, `${r.quand} · ${r.lieuTexte}`),
        r.ancien ? h('span', { class: 'muted small' }, `Ancien horaire : ${r.ancien}`) : null,
        sousTitre || (r.interlocuteurs ? h('span', { class: 'muted small' }, `Avec ${r.interlocuteurs}`) : null),
        r.note ? h('span', { class: 'muted small' }, r.note) : null),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, actions));
  }

  /* ---------- CABINET : planning ---------- */
  async function vuePlanning(semaine) {
    menu('#/planning');
    const p = await api('GET', '/api/planning' + (semaine ? '?semaine=' + semaine : ''));
    const fin = p.jours[6];
    const lien = (d, txt, lab) => h('a', { class: 'btn sec', href: `#/planning/${d}`, 'aria-label': lab }, txt);
    const corps = p.elus.map((e) => h('tr', {}, h('td', { class: 'nom' }, h('b', {}, e.nom), h('span', {}, e.fonction || '')),
      e.jours.map((j) => h('td', {},
        j.absent ? h('span', { class: 'chip a' }, 'Absent(e)') : null,
        j.rdvs.map((r) => h('a', { class: 'chip r', href: `#/caler/id=${r.id}` }, `${hm(r.heure)} ${r.objet}`)),
        j.absent || j.date < p.aujourdhui ? null : j.dispos.map((d) => h('a', { class: 'chip d', href: `#/caler/${e.id}|${j.date}|${d.debut}`, title: 'Caler un rendez-vous sur ce créneau' }, `${hm(d.debut)} – ${hm(d.fin)}`))))));
    vue.replaceChildren(
      h('div', { class: 'ligne-titre' }, titre(`Semaine du ${jourMoyen(p.lundi)} au ${jourMoyen(fin)}`, 'Disponibilités déclarées par les élus et rendez-vous calés par le cabinet.'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, lien(addDays(p.lundi, -7), '‹', 'Semaine précédente'), lien(mondayOf(p.aujourdhui), 'Cette semaine'), lien(addDays(p.lundi, 7), '›', 'Semaine suivante'),
          h('a', { class: 'btn', href: '#/caler' }, '+ Caler un rendez-vous'))),
      h('div', { class: 'legende' }, h('span', {}, h('i', { style: 'background:#DDEFE3;border:1px solid #9CCBAE' }), 'Disponible (cliquer pour caler)'), h('span', {}, h('i', { style: 'background:#94243A' }), 'Rendez-vous calé'),
        h('span', {}, h('i', { style: 'background:repeating-linear-gradient(45deg,#E4E0DD 0 4px,#F4F1EF 4px 8px);border:1px solid #CFC8C3' }), 'Absent(e)')),
      h('div', { class: 'planning' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Élu'), p.jours.map((d) => h('th', { class: d === p.aujourdhui ? 'auj' : null }, jourCourt(d))))), h('tbody', {}, corps)))
    );
  }

  /* ---------- CABINET : liste des rendez-vous ---------- */
  async function vueRdvs() {
    menu('#/rdvs');
    const { rdvs } = await api('GET', '/api/rdvs');
    const actifs = rdvs.filter((r) => r.statut !== 'annule');
    vue.replaceChildren(h('div', { class: 'ligne-titre' }, titre('Rendez-vous à venir', `${actifs.length} rendez-vous calé${actifs.length > 1 ? 's' : ''}.`), h('a', { class: 'btn', href: '#/caler' }, '+ Caler un rendez-vous')),
      ...(rdvs.length ? rdvs.map((r) => carteRdv({ ...r, modifie: !!r.ancienDebut && r.ancienDebut !== r.debut },
        r.statut === 'annule' ? [] : [h('a', { class: 'btn sec', href: `#/caler/id=${r.id}` }, 'Modifier'),
          h('button', { class: 'btn danger', type: 'button', onclick: async () => {
            if (!confirm(`Annuler « ${r.objet} » ? Une annulation part à chaque élu concerné.`)) return;
            try { await api('DELETE', '/api/rdvs/' + r.id); toast('Rendez-vous annulé, élus prévenus'); vueRdvs(); } catch (e) { toast(e.message); }
          } }, 'Annuler')],
        h('span', { class: 'muted small' }, 'Élus : ' + r.elus.map((e) => e.nom).join(', ') + (r.interlocuteurs ? ` · Avec ${r.interlocuteurs}` : ''))))
        : [h('div', { class: 'carte' }, h('p', { class: 'muted', style: 'margin:0' }, 'Aucun rendez-vous à venir.'))]));
  }

  /* ---------- CABINET : caler / modifier un rendez-vous ---------- */
  async function vueCaler(id, prerempli) {
    menu(id ? '#/rdvs' : '#/caler');
    const [{ elus }, existant] = await Promise.all([api('GET', '/api/planning'), id ? api('GET', '/api/rdvs/' + id) : Promise.resolve(null)]);
    const r = existant ? existant.rdv : null;
    const [preElu, preDate, preHeure] = prerempli ? decodeURIComponent(prerempli).split('|') : [];
    const sel = new Set(r ? r.eluIds : preElu ? [preElu] : []);
    let lieu = r ? r.lieu : 'reunion';
    let piece = null;
    const objet = h('input', { type: 'text', id: 'objet', value: r ? r.objet : '', required: true });
    const date = h('input', { type: 'date', id: 'date', value: r ? r.debut.slice(0, 10) : preDate || '' , min: S.aujourdhui });
    const heure = h('input', { type: 'time', id: 'heure', value: r ? r.debut.slice(11) : preHeure || '' });
    const duree = h('select', { id: 'duree' }, [[30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, 'Demi-journée']].map(([v, t]) => h('option', { value: v, selected: (r ? r.duree : 60) === v }, t)));
    const lieuAutre = h('input', { type: 'text', id: 'lautre', placeholder: 'Préciser le lieu (adresse, site…)', value: r ? r.lieuAutre : '', 'aria-label': 'Préciser le lieu' });
    const inter = h('input', { type: 'text', id: 'inter', placeholder: 'Nom, structure, téléphone', value: r ? r.interlocuteurs : '' });
    const note = h('textarea', { id: 'note', rows: 3 }, r ? r.note : '');
    const fichier = h('input', { type: 'file', id: 'pj' });
    const retirer = h('input', { type: 'checkbox' });
    const alertes = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
    const creneaux = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
    const titreCreneaux = h('h2', { style: 'font-size:17px' }, 'Créneaux libres');
    let semaine = mondayOf(date.value || S.aujourdhui);

    const puces = elus.map((e) => {
      const b = h('button', { type: 'button', class: 'puce', 'aria-pressed': String(sel.has(e.id)), onclick: () => {
        sel.has(e.id) ? sel.delete(e.id) : sel.add(e.id); b.setAttribute('aria-pressed', String(sel.has(e.id))); maj();
      } }, e.nom);
      return b;
    });
    const lieux = [['reunion', 'Salle de réunion'], ['cm', 'Salle du conseil municipal'], ['autre', 'Autre']].map(([v, t]) => {
      const b = h('button', { type: 'button', class: 'puce carre', 'aria-pressed': String(lieu === v), onclick: () => { lieu = v; lieux.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === v))); lieuAutre.hidden = v !== 'autre'; } }, t);
      b.dataset.v = v; return b;
    });
    lieuAutre.hidden = lieu !== 'autre';

    async function maj() {
      const ids = [...sel];
      const nb = ids.length;
      titreCreneaux.textContent = nb ? `Créneaux libres pour ${nb === 1 ? elus.find((e) => e.id === ids[0]).nom : nb + ' élus'} – semaine du ${jourMoyen(semaine)}` : 'Choisissez au moins un élu';
      if (!nb) { creneaux.replaceChildren(); alertes.replaceChildren(); return; }
      const c = await api('POST', '/api/creneaux', { eluIds: ids, semaine, duree: Number(duree.value), exclure: id });
      creneaux.replaceChildren(...(c.creneaux.length ? c.creneaux.map((x) => h('button', { type: 'button', class: 'creneau', onclick: () => { date.value = x.date; heure.value = x.debut; semaine = mondayOf(x.date); verifier(); } },
        `${jourMoyen(x.date)} · ${hm(x.debut)} – ${hm(x.fin)}`)) : [h('p', { class: 'alerte mauvais', style: 'margin:0' }, 'Aucun créneau commun cette semaine. Vous pouvez caler quand même.')]));
      verifier();
    }
    async function verifier() {
      if (!sel.size || !date.value || !heure.value) { alertes.replaceChildren(); return; }
      const v = await api('POST', '/api/verifier', { eluIds: [...sel], date: date.value, heure: heure.value, duree: Number(duree.value), exclure: id });
      alertes.replaceChildren(...v.alertes.map((a) => h('div', { class: 'alerte ' + (a.niveau === 'ok' ? 'bon' : a.niveau === 'alerte' ? 'mauvais' : 'attention') }, a.texte)));
    }
    date.addEventListener('change', () => { semaine = mondayOf(date.value || S.aujourdhui); maj(); });
    heure.addEventListener('change', verifier);
    duree.addEventListener('change', maj);
    fichier.addEventListener('change', () => {
      const f = fichier.files[0];
      if (!f) { piece = null; return; }
      if (f.size > 700 * 1024) { toast('Pièce jointe trop lourde (700 Ko au maximum).'); fichier.value = ''; return; }
      const rd = new FileReader();
      rd.onload = () => { piece = { name: f.name, type: f.type, base64: String(rd.result).split(',')[1] }; };
      rd.readAsDataURL(f);
    });
    const nav = (n) => h('button', { type: 'button', class: 'btn sec petit', onclick: () => { semaine = addDays(semaine, 7 * n); maj(); } }, n < 0 ? '‹ Semaine précédente' : 'Semaine suivante ›');

    const envoyerBtn = h('button', { class: 'btn', type: 'submit' }, r ? 'Enregistrer et prévenir les élus' : 'Caler et envoyer l’invitation');
    const form = h('form', { class: 'carte', onsubmit: async (e) => {
      e.preventDefault();
      envoyerBtn.disabled = true;
      try {
        const body = { objet: objet.value, eluIds: [...sel], date: date.value, heure: heure.value, duree: Number(duree.value), lieu, lieuAutre: lieuAutre.value,
          interlocuteurs: inter.value, note: note.value, piece, retirerPiece: retirer.checked };
        const out = r ? await api('PUT', '/api/rdvs/' + r.id, body) : await api('POST', '/api/rdvs', body);
        const ko = out.envois.filter((x) => !x.ok);
        toast(ko.length ? `Enregistré, mais l’envoi a échoué pour : ${ko.map((x) => x.nom).join(', ')}` : out.envois.length ? `Enregistré. ${out.envois.length} courriel(s) envoyé(s).` : 'Enregistré.');
        location.hash = '#/rdvs';
      } catch (err) { toast(err.message); envoyerBtn.disabled = false; }
    } },
      h('label', { class: 'champ', for: 'objet' }, 'Objet', objet),
      h('fieldset', { style: 'border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:8px' }, h('legend', { style: 'font-weight:600;font-size:14px;margin-bottom:8px' }, 'Élu(s) concerné(s)'), h('div', { class: 'puces' }, puces)),
      h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'date' }, 'Date', date), h('label', { class: 'champ', for: 'heure' }, 'Heure', heure), h('label', { class: 'champ', for: 'duree' }, 'Durée', duree)),
      h('fieldset', { style: 'border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:8px' }, h('legend', { style: 'font-weight:600;font-size:14px;margin-bottom:8px' }, 'Lieu'), h('div', { class: 'puces' }, lieux), lieuAutre),
      h('label', { class: 'champ', for: 'inter' }, 'Interlocuteur(s)', inter),
      h('label', { class: 'champ', for: 'note' }, 'Note pour l’élu (figure dans le courriel)', note),
      h('label', { class: 'champ', for: 'pj' }, 'Pièce jointe (facultatif, 700 Ko au maximum)', fichier),
      r && r.pieceNom ? h('label', { class: 'case' }, retirer, `Retirer la pièce jointe actuelle (${r.pieceNom})`) : null,
      h('div', { style: 'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;border-top:1px solid #EFEAE7;padding-top:14px' },
        h('a', { class: 'btn sec', href: r ? '#/rdvs' : '#/planning' }, 'Annuler'), envoyerBtn));

    vue.replaceChildren(
      h('a', { href: r ? '#/rdvs' : '#/planning', style: 'font-weight:600;font-size:14px;text-decoration:none' }, r ? '← Retour aux rendez-vous' : '← Retour au planning'),
      titre(r ? 'Modifier le rendez-vous' : 'Caler un rendez-vous', r ? 'Les élus concernés recevront la mise à jour dans leur agenda ; un élu retiré reçoit une annulation.' : null),
      h('div', { class: 'colonnes' }, h('div', { class: 'principal' }, form),
        h('aside', { class: 'cote' },
          h('section', { class: 'carte' }, titreCreneaux, h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, nav(-1), nav(1)), creneaux),
          h('section', { class: 'carte' }, h('h2', { style: 'font-size:17px' }, 'Vérification du créneau choisi'), alertes),
          h('p', { class: 'muted small', style: 'margin:0' }, 'L’invitation part par courriel à chaque élu, au format de l’agenda qu’il a déclaré. Une modification ou une annulation met à jour son agenda.'))));
    maj();
  }

  /* ---------- ADMIN : utilisateurs ---------- */
  async function vueUtilisateurs() {
    menu('#/utilisateurs');
    const { users, roles, me } = await api('GET', '/api/users');
    const AG = { outlook: 'Outlook', google: 'Google Agenda', apple: 'Apple Calendrier', autre: 'Autre' };
    const nbAdmins = users.filter((u) => u.role === 'admin' && u.actif).length;
    const f = { civ: h('select', { id: 'nciv' }, ['', 'Madame', 'Monsieur'].map((c) => h('option', { value: c }, c || '—'))), prenom: h('input', { type: 'text', id: 'np' }), nom: h('input', { type: 'text', id: 'nn' }),
      email: h('input', { type: 'email', id: 'ne', placeholder: 'initiale.nom@mairie-tonnerre.fr' }), fonction: h('input', { type: 'text', id: 'nf' }),
      role: h('select', { id: 'nr' }, Object.entries(roles).map(([k, v]) => h('option', { value: k }, v))), lien: h('input', { type: 'checkbox', checked: true }) };
    const patch = async (u, body, msg) => { try { await api('PATCH', '/api/users/' + u.id, body); toast(msg); vueUtilisateurs(); } catch (e) { toast(e.message); } };
    const lignes = users.map((u) => h('tr', { style: u.actif ? null : 'opacity:.6' },
      h('td', {}, h('b', {}, `${u.prenom} ${u.nom}`), ' ', u.role === 'admin' ? h('span', { class: 'badge admin' }, 'Administrateur') : null, !u.actif ? h('span', { class: 'badge rouge' }, 'Désactivé') : null,
        h('br'), h('span', { class: 'muted small' }, `${u.fonction || ''}${u.fonction ? ' · ' : ''}${u.email}`)),
      h('td', {}, h('select', { 'aria-label': `Rôle de ${u.prenom} ${u.nom}`, disabled: u.id === me && nbAdmins <= 1 ? true : null, onchange: (e) => patch(u, { role: e.target.value }, 'Rôle modifié') },
        Object.entries(roles).map(([k, v]) => h('option', { value: k, selected: u.role === k }, v)))),
      h('td', {}, u.role === 'elu' ? (AG[u.agenda] || h('span', { class: 'badge jaune' }, 'Pas encore réglé')) : '—'),
      h('td', {}, u.role === 'elu' ? (u.majDispos ? new Date(u.majDispos).toLocaleDateString('fr-FR') : 'jamais') : '—'),
      h('td', { class: 'act' },
        h('button', { class: 'btn sec petit', type: 'button', onclick: () => modifier(u) }, 'Modifier'), ' ',
        h('button', { class: 'btn sec petit', type: 'button', onclick: async () => { try { const r = await api('POST', `/api/users/${u.id}/lien`); toast(r.envoye ? `Lien de connexion envoyé à ${u.email}` : 'Courriel non configuré : lien non envoyé'); } catch (e) { toast(e.message); } } }, 'Envoyer un lien'), ' ',
        h('button', { class: 'btn sec petit', type: 'button', onclick: () => patch(u, { actif: !u.actif }, u.actif ? 'Compte désactivé' : 'Compte réactivé') }, u.actif ? 'Désactiver' : 'Réactiver'))));
    vue.replaceChildren(
      titre('Utilisateurs', 'Élu : ses disponibilités et ses rendez-vous. Secrétariat : planning de tous les élus et calage des rendez-vous. Administrateur : idem, plus cette page. Il reste toujours au moins un administrateur.'),
      h('section', { class: 'carte', style: 'border:2px solid var(--b)' }, h('h2', {}, 'Ajouter un utilisateur'),
        h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'nciv', style: 'flex:0 1 130px' }, 'Civilité', f.civ), h('label', { class: 'champ', for: 'np' }, 'Prénom', f.prenom), h('label', { class: 'champ', for: 'nn' }, 'Nom', f.nom),
          h('label', { class: 'champ', for: 'ne', style: 'flex:1 1 260px' }, 'Adresse e-mail', f.email)),
        h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'nf', style: 'flex:2 1 300px' }, 'Fonction', f.fonction), h('label', { class: 'champ', for: 'nr' }, 'Rôle', f.role),
          h('label', { class: 'case', style: 'min-height:46px' }, f.lien, 'Envoyer un lien de connexion'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            try { await api('POST', '/api/users', { civilite: f.civ.value, prenom: f.prenom.value, nom: f.nom.value, email: f.email.value, fonction: f.fonction.value, role: f.role.value, envoyerLien: f.lien.checked }); toast('Utilisateur créé'); vueUtilisateurs(); } catch (e) { toast(e.message); }
          } }, 'Créer'))),
      h('div', { class: 'tableau' }, h('table', {}, h('thead', {}, h('tr', {}, ['Personne', 'Rôle', 'Agenda déclaré', 'Dispos mises à jour', ''].map((t) => h('th', {}, t)))), h('tbody', {}, lignes))));
  }

  function modifier(u) {
    const d = h('dialog');
    const civ = h('select', { id: 'mciv' }, ['', 'Madame', 'Monsieur'].map((c) => h('option', { value: c, selected: u.civilite === c }, c || '—')));
    const prenom = h('input', { type: 'text', id: 'mp', value: u.prenom }), nom = h('input', { type: 'text', id: 'mn', value: u.nom });
    const email = h('input', { type: 'email', id: 'me', value: u.email }), fonction = h('input', { type: 'text', id: 'mf', value: u.fonction || '' });
    d.append(h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try { await api('PATCH', '/api/users/' + u.id, { civilite: civ.value, prenom: prenom.value, nom: nom.value, email: email.value, fonction: fonction.value }); d.close(); d.remove(); toast('Fiche enregistrée'); vueUtilisateurs(); } catch (err) { toast(err.message); }
    } }, h('h2', { style: 'font-size:20px' }, 'Modifier la fiche'),
      h('div', { class: 'rangee' }, h('label', { class: 'champ', for: 'mciv', style: 'flex:0 1 130px' }, 'Civilité', civ), h('label', { class: 'champ', for: 'mp' }, 'Prénom', prenom), h('label', { class: 'champ', for: 'mn' }, 'Nom', nom)),
      h('label', { class: 'champ', for: 'me' }, 'Adresse e-mail (identifiant)', email), h('label', { class: 'champ', for: 'mf' }, 'Fonction', fonction),
      h('div', { style: 'display:flex;justify-content:flex-end;gap:10px' }, h('button', { type: 'button', class: 'btn sec', onclick: () => { d.close(); d.remove(); } }, 'Annuler'), h('button', { type: 'submit', class: 'btn' }, 'Enregistrer'))));
    document.body.append(d);
    d.showModal();
  }

  /* ---------- démarrage ---------- */
  (async function () {
    try { const cf = await (await fetch('/api/config')).json(); S.portail = cf.portail || ''; S.appId = cf.appId || 'agenda'; } catch { /* sans portail */ }
    try {
      const r = await fetch('/api/moi', { credentials: 'same-origin' });
      if (!r.ok) return afficherConnexion();
      Object.assign(S, await r.json());
      if (location.search.includes('erreur=')) history.replaceState(null, '', location.pathname + location.hash);
      router();
    } catch { afficherConnexion(); }
  })();
})();
