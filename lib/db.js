'use strict';
/**
 * Stockage : Firestore si FIREBASE_SERVICE_ACCOUNT est défini (collections préfixées « agenda_ »,
 * ce qui permet de partager le projet Firebase du Portail Tonnerre), sinon fichier JSON local.
 * Les collections sont gardées en cache mémoire (une seule instance Render) : peu de lectures Firestore.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const newId = () => crypto.randomBytes(9).toString('base64url');

class JsonStore {
  constructor(file) {
    this.file = file;
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    this.timer = null;
    this.name = 'fichier local';
  }
  c(col) { return this.data[col] || (this.data[col] = {}); }
  async all(col) { return Object.values(this.c(col)).map(clone); }
  async get(col, id) { return clone(this.c(col)[id]) || null; }
  async set(col, id, doc) { this.c(col)[id] = clone({ ...doc, id }); this.save(); return clone(this.c(col)[id]); }
  async del(col, id) { delete this.c(col)[id]; this.save(); }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    }, 100);
  }
}

class FirestoreStore {
  constructor() {
    const admin = require('firebase-admin');
    let raw = String(process.env.FIREBASE_SERVICE_ACCOUNT).trim().replace(/^﻿/, '');
    if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    let cred;
    try { cred = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT illisible : collez tout le contenu du fichier .json'); }
    const app = admin.initializeApp({ credential: admin.credential.cert(cred) }, 'agenda');
    this.fs = app.firestore();
    this.fs.settings({ ignoreUndefinedProperties: true });
    this.prefix = process.env.FIRESTORE_PREFIX || 'agenda_';
    this.cache = {};
    this.name = 'Firestore';
  }
  col(c) { return this.fs.collection(this.prefix + c); }
  async load(c) {
    if (!this.cache[c]) {
      this.cache[c] = this.col(c).get().then((s) => Object.fromEntries(s.docs.map((d) => [d.id, { ...d.data(), id: d.id }])))
        .catch((e) => { delete this.cache[c]; throw e; });
    }
    return this.cache[c];
  }
  async all(c) { return Object.values(await this.load(c)).map(clone); }
  async get(c, id) { return clone((await this.load(c))[id]) || null; }
  async set(c, id, doc) {
    const v = clone({ ...doc, id });
    await this.col(c).doc(id).set(v);
    (await this.load(c))[id] = v;
    return clone(v);
  }
  async del(c, id) { await this.col(c).doc(id).delete(); delete (await this.load(c))[id]; }
}

const store = process.env.FIREBASE_SERVICE_ACCOUNT
  ? new FirestoreStore()
  : new JsonStore(process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'agenda.json'));

module.exports = { db: store, newId, clone };
