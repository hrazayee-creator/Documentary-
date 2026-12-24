// منطق گنجینه: یک کلید اصلی تصادفی (MasterKey) که همهٔ داده‌ها را رمز می‌کند.
// این کلید دو بار قفل می‌شود: یک بار با رمز (PIN) و یک بار با کد بازیابی.
import * as C from './crypto.js';
import * as DB from './db.js';

let raw = null;        // کلید اصلی، فقط در حافظهٔ همین تب (وقتی باز است)
let key = null;        // همان کلید به‌صورت CryptoKey
let staged = null;     // راه‌اندازی یا تغییر کد بازیابی که هنوز تأیید نشده

const enc = new TextEncoder();
const dec = new TextDecoder();

export const isUnlocked = () => !!key;
export const isValidPin = (p) => /^\d{6,12}$/.test(p);

export async function hasVault() {
  return !!(await DB.kvGet('auth'));
}

async function setSession(bytes) {
  raw = bytes;
  key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export function lock() {
  raw = null;
  key = null;
  staged = null;
}

// ---------- راه‌اندازی ----------

// رمز را می‌گیرد، کلید اصلی و کد بازیابی می‌سازد. تا تأیید کد ذخیره نمی‌شود.
export async function beginSetup(pin) {
  if (!isValidPin(pin)) throw new Error('invalid-pin');
  const master = C.rand(32);
  const pinSalt = C.rand(16);
  const pinWrap = await C.encryptBytes(await C.deriveKey(pin, pinSalt), master);
  const code = C.makeRecoveryCode();
  const recSalt = C.rand(16);
  const recWrap = await C.encryptBytes(await C.deriveKey(C.normalizeRecovery(code), recSalt), master);
  staged = { auth: { v: 1, pinSalt, pinWrap, recSalt, recWrap }, raw: master };
  return code;
}

// ساخت کد بازیابی جدید برای گنجینهٔ باز. کد قبلی بعد از تأیید کد جدید از کار می‌افتد.
export async function beginRecoveryRegen() {
  if (!raw) throw new Error('locked');
  const cur = await DB.kvGet('auth');
  const code = C.makeRecoveryCode();
  const recSalt = C.rand(16);
  const recWrap = await C.encryptBytes(await C.deriveKey(C.normalizeRecovery(code), recSalt), raw);
  staged = { auth: { ...cur, recSalt, recWrap }, raw };
  return code;
}

export function cancelStage() {
  staged = null;
}

// کاربر کد را دوباره وارد می‌کند. فقط در صورت درست بودن، ذخیره و باز می‌شود.
export async function confirmRecovery(input) {
  if (!staged) throw new Error('nothing-staged');
  const r = await unwrapRecovery(staged.auth, input);
  if (!r) return false;
  await DB.kvSet('auth', staged.auth);
  await setSession(r);
  staged = null;
  return true;
}

// ---------- ورود ----------

const delayFor = (n) => (n < 3 ? 0 : Math.min(60000, 2000 * 2 ** (n - 3)));

export async function unlockWithPin(pin) {
  const t = (await DB.kvGet('throttle')) || { n: 0, until: 0 };
  if (t.until > Date.now()) {
    const err = new Error('throttled');
    err.seconds = Math.ceil((t.until - Date.now()) / 1000);
    throw err;
  }
  const auth = await DB.kvGet('auth');
  if (!auth) return false;
  let r = null;
  try {
    r = await C.decryptBytes(await C.deriveKey(pin, auth.pinSalt), auth.pinWrap);
  } catch (_) { /* رمز اشتباه */ }
  if (!r) {
    const n = t.n + 1;
    await DB.kvSet('throttle', { n, until: Date.now() + delayFor(n) });
    return false;
  }
  await DB.kvSet('throttle', { n: 0, until: 0 });
  await setSession(r);
  return true;
}

async function unwrapRecovery(auth, input) {
  const n = C.normalizeRecovery(input);
  if (n.length !== 32) return null;
  try {
    return await C.decryptBytes(await C.deriveKey(n, auth.recSalt), auth.recWrap);
  } catch (_) {
    return null;
  }
}

export async function unlockWithRecovery(input) {
  const auth = await DB.kvGet('auth');
  if (!auth) return false;
  const r = await unwrapRecovery(auth, input);
  if (!r) return false;
  await setSession(r);
  return true;
}

// تغییر رمز: کلید اصلی همان می‌ماند، فقط قفل رمز عوض می‌شود.
export async function changePin(pin) {
  if (!raw) throw new Error('locked');
  if (!isValidPin(pin)) throw new Error('invalid-pin');
  const cur = await DB.kvGet('auth');
  const pinSalt = C.rand(16);
  const pinWrap = await C.encryptBytes(await C.deriveKey(pin, pinSalt), raw);
  await DB.kvSet('auth', { ...cur, pinSalt, pinWrap });
}

// ---------- موارد ----------

export async function listItems() {
  if (!key) throw new Error('locked');
  const rows = await DB.allItems();
  return Promise.all(rows.map(async (r) => {
    const bytes = await C.decryptBytes(key, { iv: r.iv, ct: r.ct });
    return { ...JSON.parse(dec.decode(bytes)), id: r.id };
  }));
}

export async function saveItem(item) {
  if (!key) throw new Error('locked');
  const id = item.id || crypto.randomUUID();
  const bytes = enc.encode(JSON.stringify({ ...item, id, updated: Date.now() }));
  const { iv, ct } = await C.encryptBytes(key, bytes);
  await DB.putItem({ id, iv, ct });
  return id;
}

export async function deleteItem(id) {
  if (!key) throw new Error('locked');
  await DB.deleteItem(id);
}


// ورود زیست‌سنجی امن با WebAuthn PRF؛ کلید اصلی فقط با خروجی احراز هویت دستگاه باز می‌شود.
const BIO_KEY = 'biometric-v1';
function bioAvailable() { return !!(globalThis.PublicKeyCredential && navigator.credentials && location.protocol === 'https:'); }
function bytesToBuffer(v) { return v instanceof Uint8Array ? v : new Uint8Array(v); }
async function keyFromPrf(prfBytes, salt) {
  const material = await crypto.subtle.importKey('raw', prfBytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:new TextEncoder().encode('Ganjineh biometric unlock v1')}, material, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
}
export async function hasBiometric() { return !!(await DB.kvGet(BIO_KEY)); }
export async function enableBiometric() {
  if (!raw || !bioAvailable()) throw new Error('biometric-unavailable');
  const salt = C.rand(32);
  const challenge = C.rand(32);
  const userId = C.rand(16);
  const credential = await navigator.credentials.create({publicKey:{
    challenge, rp:{name:'گنجینه',id:location.hostname}, user:{id:userId,name:'ganjineh-user',displayName:'کاربر گنجینه'},
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}], timeout:60000, attestation:'none',
    authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},
    extensions:{prf:{eval:{first:salt}}}
  }});
  if (!credential) throw new Error('biometric-cancelled');
  const assertion = await navigator.credentials.get({publicKey:{challenge:C.rand(32),rpId:location.hostname,allowCredentials:[{type:'public-key',id:credential.rawId}],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:salt}}}}});
  const ext = assertion?.getClientExtensionResults?.() || {};
  const first = ext.prf?.results?.first;
  if (!first) throw new Error('biometric-prf-unsupported');
  const wrapped = await C.encryptBytes(await keyFromPrf(bytesToBuffer(first),salt),raw);
  await DB.kvSet(BIO_KEY,{id:C.toB64(new Uint8Array(credential.rawId)),salt,wrapped});
  return true;
}
export async function unlockWithBiometric() {
  const record = await DB.kvGet(BIO_KEY);
  if (!record || !bioAvailable()) throw new Error('biometric-unavailable');
  const assertion = await navigator.credentials.get({publicKey:{challenge:C.rand(32),rpId:location.hostname,allowCredentials:[{type:'public-key',id:C.fromB64(record.id)}],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:record.salt}}}}});
  const first = assertion?.getClientExtensionResults?.()?.prf?.results?.first;
  if (!first) throw new Error('biometric-prf-unsupported');
  const master = await C.decryptBytes(await keyFromPrf(bytesToBuffer(first),record.salt),record.wrapped);
  await setSession(master);
  return true;
}
export async function disableBiometric() { await DB.kvSet(BIO_KEY, null); }

// ---------- اعضای خانواده و مدارک ----------

async function saveEncryptedRow(store, value) {
  if (!key) throw new Error('locked');
  const id = value.id || crypto.randomUUID();
  const bytes = enc.encode(JSON.stringify({ ...value, id, updated: Date.now() }));
  const encrypted = await C.encryptBytes(key, bytes);
  await DB.putRow(store, { id, ...encrypted });
  return id;
}

async function listEncryptedRows(store) {
  if (!key) throw new Error('locked');
  const rows = await DB.allRows(store);
  return Promise.all(rows.map(async (r) => ({ ...JSON.parse(dec.decode(await C.decryptBytes(key, r))), id: r.id })));
}

export async function listFamilies() { return listEncryptedRows('families'); }
export async function saveFamily(person) {
  const name = String(person.name || '').trim();
  if (!name) throw new Error('name-required');
  return saveEncryptedRow('families', { id: person.id, name, relation: person.relation || 'سایر', note: person.note || '', photo: person.photo || '' });
}
export async function deleteFamily(id) {
  if (!key) throw new Error('locked');
  const docs = await listDocuments(id);
  for (const d of docs) await DB.deleteRow('documents', d.id);
  await DB.deleteRow('families', id);
}
export async function listDocuments(familyId) {
  const all = await listEncryptedRows('documents');
  return all.filter((d) => d.familyId === familyId).map(({ data, ...meta }) => meta);
}
export async function saveDocument(familyId, file, documentDate = null) {
  if (!key) throw new Error('locked');
  if (!file || !familyId) throw new Error('invalid-document');
  if (file.size > 15 * 1024 * 1024) throw new Error('file-too-large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const record = {
    id: crypto.randomUUID(), familyId, name: file.name, category: file.category || 'سایر', type: file.type || 'application/octet-stream',
    size: file.size, data: C.toB64(bytes), documentDate: documentDate || null, created: Date.now()
  };
  await saveEncryptedRow('documents', record);
}
export async function getDocument(id) {
  const rows = await listEncryptedRows('documents');
  return rows.find((d) => d.id === id) || null;
}
export async function deleteDocument(id) {
  if (!key) throw new Error('locked');
  await DB.deleteRow('documents', id);
}
export async function updateDocumentMeta(id, name, category, documentDate = undefined) {
  if (!key) throw new Error('locked');
  const d = await getDocument(id);
  if (!d) throw new Error('not-found');
  d.name = String(name || '').trim() || d.name;
  d.category = String(category || 'سایر');
  if (documentDate !== undefined) d.documentDate = documentDate || null;
  await saveEncryptedRow('documents', d);
}

// ---------- پشتیبان ----------

// Uint8Array ها را برای JSON به base64 تبدیل می‌کند و برعکس.
const pack = (v) => {
  if (v instanceof Uint8Array) return { $b: C.toB64(v) };
  if (Array.isArray(v)) return v.map(pack);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]));
  return v;
};
const unpack = (v) => {
  if (v && typeof v === 'object' && '$b' in v) return C.fromB64(v.$b);
  if (Array.isArray(v)) return v.map(unpack);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  return v;
};

// پشتیبان فقط داده‌های رمزشده و قفل‌ها را دارد. بدون رمز یا کد بازیابی همان پشتیبان، قابل خواندن نیست.
export async function exportBackup() {
  const auth = await DB.kvGet('auth');
  const rows = await DB.allItems();
  const families = await DB.allRows('families');
  const documents = await DB.allRows('documents');
  return JSON.stringify({ app: 'ganjineh', v: 2, at: new Date().toISOString(), auth: pack(auth), items: pack(rows), families: pack(families), documents: pack(documents) }, null, 1);
}

export async function importBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    throw new Error('bad-file');
  }
  if (!data || data.app !== 'ganjineh' || ![1, 2].includes(data.v)) throw new Error('bad-file');
  const auth = unpack(data.auth);
  const rows = unpack(data.items);
  if (!auth || !auth.pinWrap?.ct || !auth.recWrap?.ct || !Array.isArray(rows)) throw new Error('bad-file');
  const families = data.v === 2 ? unpack(data.families || []) : [];
  const documents = data.v === 2 ? unpack(data.documents || []) : [];
  if (!Array.isArray(families) || !Array.isArray(documents)) throw new Error('bad-file');
  await DB.replaceAll(auth, rows, families, documents);
  lock();
}
