# Agenda des élus – Ville de Tonnerre

Les adjoints et délégués déclarent leurs disponibilités ; le cabinet cale les rendez-vous ; chaque rendez-vous part par courriel sous forme d'invitation d'agenda (Outlook, Google Agenda, Apple Calendrier), avec mise à jour ou annulation automatique, et un rappel la veille au matin.

- **Élu** : son réglage (type d'agenda, adresse de réception), ses disponibilités, ses rendez-vous.
- **Secrétariat** : planning de tous les élus, calage, modification, annulation.
- **Administrateur** : idem, plus la page Utilisateurs (création, rôle, désactivation). Il reste toujours au moins un administrateur.

Au tout premier démarrage, l'appli crée 18 fiches : Xavier Guinot (administrateur), Sylvie Galand (secrétariat) et les 16 adjoints et délégués de l'organigramme du 26/05/2026. Ensuite, tout se gère dans la page Utilisateurs.

## Déploiement (Render, offre gratuite, sans Shell)

### 1. GitHub
Créer un dépôt `agenda-elus` et y glisser **le contenu** du dossier (pas le zip, pas le dossier lui-même) : `server.js`, `package.json`, `lib/`, `public/`, `scripts/`, `.github/`, `README.md`.

### 2. Firebase (on réutilise le projet `portail-tonnerre`)
Les données sont rangées à part grâce au préfixe `agenda_`. On peut reprendre la même clé de service que celle du portail.

### 3. Render › New › Web Service
- Dépôt : `agenda-elus` ; Build : `npm install` ; Start : `npm start`.
- Variables d'environnement :

| Variable | Valeur |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | `https://agenda-elus.onrender.com` (l'adresse donnée par Render) |
| `FIREBASE_SERVICE_ACCOUNT` | le JSON de la clé de service (coller tel quel) |
| `FIRESTORE_PREFIX` | `agenda_` (facultatif, c'est la valeur par défaut) |
| `BREVO_SMTP_USER` / `BREVO_SMTP_KEY` | identifiant et clé SMTP Brevo (recommandé : vraie invitation d'agenda) |
| `BREVO_API_KEY` | à défaut du SMTP : l'invitation part en pièce jointe .ics |
| `MAIL_FROM` | `secretariat@mairie-tonnerre.fr` (adresse validée dans Brevo) |
| `MAIL_FROM_NAME` | `Cabinet du Maire – Ville de Tonnerre` |
| `CRON_KEY` | une longue phrase au hasard (sert aux rappels) |
| `PORTAIL_URL` | `https://portail-tonnerre.onrender.com` |
| `PORTAIL_APP_ID` | `agenda` |
| `PORTAIL_CLE_CONNECTEUR` | la clé créée à l'étape 4 |

### 4. Portail Tonnerre › Vérification › Applications › Ajouter
- Nom : Agenda des élus ; identifiant : `agenda` ; adresse : celle de Render ; mode : connecteur (kit).
- Rôles : `Élu`, `Secrétariat`, `Administrateur`.
- **Décocher « administrateurs d'office »** (seules les personnes autorisées entrent).
- Créer la clé du connecteur et la coller dans Render (`PORTAIL_CLE_CONNECTEUR`), puis « Tester ».

Le portail ouvre ou ferme l'accès. Le rôle d'un compte existant se règle dans l'appli (page Utilisateurs).

### 5. Rappels de la veille (GitHub › Settings › Secrets and variables › Actions)
Deux secrets : `APP_URL` (adresse de l'appli) et `CRON_KEY` (même valeur que dans Render). Le rappel part chaque matin vers 7 h 30 ; un élu ne le reçoit jamais deux fois. Test manuel : onglet Actions › Rappels de la veille › Run workflow.

## Vérification
`npm test` : 24 tests de bout en bout (connexion, droits, disponibilités, calage, invitation REQUEST, modification SEQUENCE+1, retrait = CANCEL, annulation, rappels, administration, portail).
