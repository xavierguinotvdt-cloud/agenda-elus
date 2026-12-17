# Agenda des élus – Ville de Tonnerre et CCLTB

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
| `MAIL_FROM_CCLTB` | `dircab@ccltb.fr` (facultatif, c'est la valeur par défaut ; adresse validée dans Brevo) |
| `MAIL_FROM_NAME_CCLTB` | `Cabinet du Président – CCLTB` (facultatif, valeur par défaut) |
| `CRON_KEY` | une longue phrase au hasard (sert aux rappels) |
| `PORTAIL_URL` | `https://portail-tonnerre.onrender.com` |
| `PORTAIL_APP_ID` | l'identifiant affiché par le portail à l'ajout de l'appli (`agenda-des-elus` si le nom saisi est « Agenda des élus ») |
| `PORTAIL_CLE_CONNECTEUR` | la clé créée à l'étape 4 |

### 4. Portail Tonnerre › Vérification › Applications › Ajouter
- Nom : Agenda des élus (le portail en tire l’identifiant `agenda-des-elus`, affiché à l’ajout) ; adresse : celle de Render ; mode : connecteur (kit).
- Rôles : `Élu`, `Secrétariat`, `Administrateur`.
- **Décocher « administrateurs d'office »** (seules les personnes autorisées entrent).
- Créer la clé du connecteur et la coller dans Render (`PORTAIL_CLE_CONNECTEUR`), puis « Tester ».

Le portail ouvre ou ferme l'accès. Le rôle d'un compte existant se règle dans l'appli (page Utilisateurs).

### 5. Rappels de la veille (GitHub › Settings › Secrets and variables › Actions)
Deux secrets : `APP_URL` (adresse de l'appli) et `CRON_KEY` (même valeur que dans Render). Le rappel part chaque matin vers 7 h 30 ; un élu ne le reçoit jamais deux fois. Test manuel : onglet Actions › Rappels de la veille › Run workflow.

## Vérification
`npm test` : 38 tests de bout en bout (connexion, droits, disponibilités, calage, invitation REQUEST, modification SEQUENCE+1, retrait = CANCEL, annulation, rappels, abonnement d'agenda, administration, Ville et CCLTB, portail).

## Abonnement d'agenda
- Chaque élu dispose, dans « Mon réglage », d'une adresse personnelle et secrète (`/abonnement/<jeton>.ics`) à ajouter une fois pour toutes dans Outlook, Google Agenda ou l'app Calendrier de l'iPhone/Mac. Tous ses rendez-vous, Ville et CCLTB (des 90 derniers jours et à venir), y apparaissent ; modifications et annulations suivent seules.
- C'est l'agenda de l'élu qui relit l'adresse : environ toutes les heures pour Outlook et Apple, plus lentement pour Google (plusieurs heures, parfois une journée). Les courriels d'invitation restent envoyés comme avant : ils restent le canal fiable pour un rendez-vous calé le jour même.
- Les événements de l'abonnement ont leur propre identifiant (`abo-…`) : ils ne touchent jamais au rendez-vous accepté depuis le courriel (qui apparaît alors en double ; l'élu abonné peut se contenter de lire le courriel).
- Bouton « Changer d'adresse » : l'ancienne cesse aussitôt de fonctionner. Page Utilisateurs : colonne « Abonnement » (agenda reconnu et date de dernière lecture). L'adresse secrète n'est jamais montrée qu'à l'élu.
- Rien à configurer dans Render : l'adresse s'appuie sur `APP_URL`.

## Ville et CCLTB
- Une seule fiche par élu, avec un mandat Ville, un mandat CCLTB, ou les deux (Emilie Orgel, Pascal Lenoir) : une seule saisie des disponibilités, et aucun double rendez-vous possible.
- Chaque rendez-vous appartient à une collectivité : expéditeur, signature, couleurs et salles proposées en dépendent (Ville : salle de réunion, salle du conseil municipal ; CCLTB : salles Delprat A, Delprat B, Gamay ; « Autre » partout).
- Secrétariat Ville (Sylvie Galand) : élus Ville ; secrétariat CCLTB (Cécile Nony, contact@ccltb.fr) : vice-présidents. Les rendez-vous de l'autre collectivité apparaissent « Occupé – Ville / CCLTB », sans détail. Administrateur : tout, avec un filtre Ville / CCLTB / Tous.
- Au premier démarrage de cette version, l'appli ajoute une seule fois les 7 vice-présidents qui n'ont pas de fiche, le mandat CCLTB d'Emilie Orgel et de Pascal Lenoir (avec leur adresse @ccltb.fr reconnue à la connexion) et la fiche de Cécile Nony.
- Brevo : `dircab@ccltb.fr` doit figurer parmi les expéditeurs validés du compte Brevo utilisé (Expéditeurs, domaine, IP).
- Portail Tonnerre : donner l'accès à l'agenda à Cécile Nony et aux vice-présidents.
