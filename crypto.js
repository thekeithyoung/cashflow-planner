/* Cashflow encryption: AES-GCM with a key made from your PIN or password (PBKDF2, SHA-256).
   Used for the app lock (data stored encrypted on this device) and for password-protected backups.
   Runs entirely on the device with the browser's built-in Web Crypto. */
(function (root) {
  'use strict';
  const ITER = 310000;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const subtle = () => { const c = (typeof crypto !== 'undefined' && crypto.subtle) || null; if (!c) throw new Error('Encryption is not available in this browser.'); return c; };

  async function deriveKey(secret, salt) {
    const base = await subtle().importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function newSalt() { return crypto.getRandomValues(new Uint8Array(16)); }
  async function encryptWithKey(key, salt, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
    return { cashflowEncrypted: 1, salt: b64(salt), iv: b64(iv), data: b64(data) };
  }
  async function decryptWithKey(key, box) {
    const out = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data));
    return dec.decode(out);
  }
  /* One-shot helpers for backups. */
  async function encryptText(password, text) { const salt = newSalt(); return encryptWithKey(await deriveKey(password, salt), salt, text); }
  async function decryptText(password, box) {
    try { return await decryptWithKey(await deriveKey(password, unb64(box.salt)), box); }
    catch (e) { throw new Error('wrong-password'); }
  }
  const isBox = o => !!(o && o.cashflowEncrypted === 1 && o.salt && o.iv && o.data);

  const api = { deriveKey, newSalt, encryptWithKey, decryptWithKey, encryptText, decryptText, isBox, b64, unb64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CashflowCrypto = api;
})(typeof window !== 'undefined' ? window : this);
