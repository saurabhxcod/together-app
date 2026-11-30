// Storage layer. Two interchangeable implementations:
//  - FirestoreStore: used when FIREBASE_SERVICE_ACCOUNT (path or JSON) is set.
//  - FileStore: a local JSON database used otherwise (dev / self-hosting).
// Both expose the same small async API, keyed by the PRD's collection names.
const fs = require('fs');
const path = require('path');

const COLLECTIONS = [
  'users', 'couples', 'devices', 'appRestrictions',
  'usageRecords', 'unlockRequests', 'otpRecords', 'activity', 'notifications',
];

function matches(doc, where) {
  return Object.entries(where).every(([k, v]) => doc[k] === v);
}

class FileStore {
  constructor(file) {
    this.file = file;
    this.data = {};
    for (const c of COLLECTIONS) this.data[c] = {};
    if (fs.existsSync(file)) {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const c of COLLECTIONS) this.data[c] = loaded[c] || {};
    }
    this.timer = null;
  }
  persist() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    }, 50);
  }
  async get(col, id) {
    const d = this.data[col][id];
    return d ? { ...d } : null;
  }
  async set(col, id, doc) {
    this.data[col][id] = { ...doc };
    this.persist();
    return { ...doc };
  }
  async update(col, id, patch) {
    const cur = this.data[col][id];
    if (!cur) return null;
    this.data[col][id] = { ...cur, ...patch };
    this.persist();
    return { ...this.data[col][id] };
  }
  async del(col, id) {
    delete this.data[col][id];
    this.persist();
  }
  async find(col, where = {}) {
    return Object.values(this.data[col]).filter((d) => matches(d, where)).map((d) => ({ ...d }));
  }
}

class FirestoreStore {
  constructor(db) {
    this.db = db;
  }
  async get(col, id) {
    const s = await this.db.collection(col).doc(id).get();
    return s.exists ? s.data() : null;
  }
  async set(col, id, doc) {
    await this.db.collection(col).doc(id).set(doc);
    return doc;
  }
  async update(col, id, patch) {
    const ref = this.db.collection(col).doc(id);
    const s = await ref.get();
    if (!s.exists) return null;
    await ref.update(patch);
    return { ...s.data(), ...patch };
  }
  async del(col, id) {
    await this.db.collection(col).doc(id).delete();
  }
  async find(col, where = {}) {
    let q = this.db.collection(col);
    for (const [k, v] of Object.entries(where)) q = q.where(k, '==', v);
    const snap = await q.get();
    return snap.docs.map((d) => d.data());
  }
}

function createStore() {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (sa) {
    const admin = require('firebase-admin');
    const cred = sa.trim().startsWith('{') ? JSON.parse(sa) : require(path.resolve(sa));
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(cred) });
    console.log('[store] Using Firebase Firestore');
    return { store: new FirestoreStore(admin.firestore()), admin };
  }
  const file = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');
  console.log(`[store] Using local JSON store at ${file}`);
  return { store: new FileStore(file), admin: null };
}

module.exports = { createStore, FileStore };
