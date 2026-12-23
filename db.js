// لایهٔ ذخیره‌سازی روی IndexedDB. فقط داده‌های رمزنگاری‌شده و کلیدهای قفل‌شده ذخیره می‌شوند.
const DB_NAME = 'ganjineh';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('families')) db.createObjectStore('families', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

const reqP = (r) => new Promise((res, rej) => {
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

const txP = (db, stores, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(stores, mode);
  fn(t);
  t.oncomplete = () => res();
  t.onerror = () => rej(t.error);
  t.onabort = () => rej(t.error);
});

export async function kvGet(key) {
  const db = await open();
  return reqP(db.transaction('kv').objectStore('kv').get(key));
}

export async function kvSet(key, value) {
  const db = await open();
  return txP(db, 'kv', 'readwrite', (t) => t.objectStore('kv').put(value, key));
}

export async function allItems() {
  const db = await open();
  return reqP(db.transaction('items').objectStore('items').getAll());
}

export async function putItem(rec) {
  const db = await open();
  return txP(db, 'items', 'readwrite', (t) => t.objectStore('items').put(rec));
}

export async function deleteItem(id) {
  const db = await open();
  return txP(db, 'items', 'readwrite', (t) => t.objectStore('items').delete(id));
}


export async function allRows(store) {
  const db = await open();
  return reqP(db.transaction(store).objectStore(store).getAll());
}

export async function putRow(store, rec) {
  const db = await open();
  return txP(db, store, 'readwrite', (t) => t.objectStore(store).put(rec));
}

export async function deleteRow(store, id) {
  const db = await open();
  return txP(db, store, 'readwrite', (t) => t.objectStore(store).delete(id));
}

// جایگزینی کامل (برای وارد کردن پشتیبان) در یک تراکنش.
export async function replaceAll(auth, rows, families = [], documents = []) {
  const db = await open();
  return txP(db, ['kv', 'items', 'families', 'documents'], 'readwrite', (t) => {
    t.objectStore('kv').clear();
    t.objectStore('items').clear();
    t.objectStore('families').clear();
    t.objectStore('documents').clear();
    t.objectStore('kv').put(auth, 'auth');
    for (const r of rows) t.objectStore('items').put(r);
    for (const r of families) t.objectStore('families').put(r);
    for (const r of documents) t.objectStore('documents').put(r);
  });
}
