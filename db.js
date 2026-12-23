// لایهٔ ذخیره‌سازی روی IndexedDB. فقط داده‌های رمزنگاری‌شده و کلیدهای قفل‌شده ذخیره می‌شوند.
const DB_NAME = 'ganjineh';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('kv');
        db.createObjectStore('items', { keyPath: 'id' });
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

// جایگزینی کامل (برای وارد کردن پشتیبان) در یک تراکنش.
export async function replaceAll(auth, rows) {
  const db = await open();
  return txP(db, ['kv', 'items'], 'readwrite', (t) => {
    t.objectStore('kv').clear();
    t.objectStore('items').clear();
    t.objectStore('kv').put(auth, 'auth');
    for (const r of rows) t.objectStore('items').put(r);
  });
}
