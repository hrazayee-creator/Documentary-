// رمزنگاری: همهٔ کلیدها با Web Crypto API ساخته و استفاده می‌شوند.
const enc = new TextEncoder();
export const PBKDF2_ITERATIONS = 310000;

export const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export function toB64(bytes) {
  let s = '';
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}

export function fromB64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

// از رمز متنی (PIN یا کد بازیابی) یک کلید AES-256 می‌سازد.
export async function deriveKey(secret, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytes(key, bytes) {
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { iv, ct };
}

export async function decryptBytes(key, { iv, ct }) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
}

// کد بازیابی: ۲۰ بایت تصادفی (۱۶۰ بیت) به‌صورت Crockford base32 (۳۲ نویسه، ۸ گروه).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function makeRecoveryCode() {
  const bytes = rand(20);
  let val = 0;
  let bits = 0;
  let out = '';
  for (const b of bytes) {
    val = ((val << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g).join('-');
}

// ورودی کاربر را به شکل استاندارد تبدیل می‌کند: بدون خط تیره، بزرگ، و اشتباه‌های رایج اصلاح می‌شوند.
export function normalizeRecovery(input) {
  return String(input || '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
}
