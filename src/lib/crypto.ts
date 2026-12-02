import { BLUEPRINT_CONSTRAINTS, type LedgerEntryPayload, type UserVaultDoc } from '../types/ledger';

const PBKDF2_ITERATIONS = 250_000;
const KEY_VERIFICATION_SENTINEL = 'VAULTLEDGER_KEY_VERIFIED_V1';
const KEYSTORE_DB_NAME = 'vaultledger-keystore';
const KEYSTORE_STORE_NAME = 'masterKeys';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  return base64ToBytes(padded);
}

async function deriveWrappingKey(passphrase: string, saltBytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function aesGcmEncrypt(
  key: CryptoKey,
  plaintextBytes: Uint8Array<ArrayBuffer>
): Promise<{ ciphertext: string; iv: string }> {
  const ivBuffer = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuffer);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintextBytes);
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

async function aesGcmDecrypt(key: CryptoKey, ciphertextB64: string, ivB64: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = base64ToBytes(ivB64);
  const cipherBytes = base64ToBytes(ciphertextB64);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  const outBuf = new ArrayBuffer(decrypted.byteLength);
  const out = new Uint8Array(outBuf);
  out.set(new Uint8Array(decrypted));
  return out;
}

export async function createVaultKeyMaterial(passphrase: string): Promise<{
  masterKey: CryptoKey;
  salt: string;
  wrappedKey: string;
  wrapIv: string;
  keyCheck: string;
  keyCheckIv: string;
}> {
  const saltBuf = new ArrayBuffer(16);
  const saltBytes = new Uint8Array(saltBuf);
  crypto.getRandomValues(saltBytes);

  const rawKeyBuf = new ArrayBuffer(32);
  const rawMasterKey = new Uint8Array(rawKeyBuf);
  crypto.getRandomValues(rawMasterKey);

  const wrappingKey = await deriveWrappingKey(passphrase, saltBytes);
  const wrapped = await aesGcmEncrypt(wrappingKey, rawMasterKey);

  // Import non-extractable runtime masterKey
  const masterKey = await crypto.subtle.importKey(
    'raw',
    rawMasterKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  // Wipe temporary raw key bytes in memory
  rawMasterKey.fill(0);

  const enc = new TextEncoder();
  const sentinelRaw = enc.encode(KEY_VERIFICATION_SENTINEL);
  const sentinelBuf = new ArrayBuffer(sentinelRaw.byteLength);
  const sentinelBytes = new Uint8Array(sentinelBuf);
  sentinelBytes.set(sentinelRaw);
  const check = await aesGcmEncrypt(masterKey, sentinelBytes);

  return {
    masterKey,
    salt: bytesToBase64(saltBytes),
    wrappedKey: wrapped.ciphertext,
    wrapIv: wrapped.iv,
    keyCheck: check.ciphertext,
    keyCheckIv: check.iv,
  };
}

export async function unlockVaultKeyMaterial(
  passphrase: string,
  vault: Pick<UserVaultDoc, 'salt' | 'wrappedKey' | 'wrapIv' | 'keyCheck' | 'keyCheckIv'>
): Promise<CryptoKey> {
  const saltBytes = base64ToBytes(vault.salt);
  const wrappingKey = await deriveWrappingKey(passphrase, saltBytes);

  let rawMasterKey: Uint8Array<ArrayBuffer>;
  try {
    rawMasterKey = await aesGcmDecrypt(wrappingKey, vault.wrappedKey, vault.wrapIv);
  } catch {
    throw new Error('Incorrect vault passphrase. Please try again.');
  }

  const masterKey = await crypto.subtle.importKey(
    'raw',
    rawMasterKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  rawMasterKey.fill(0);

  try {
    const checkBytes = await aesGcmDecrypt(masterKey, vault.keyCheck, vault.keyCheckIv);
    const decoded = new TextDecoder().decode(checkBytes);
    if (decoded !== KEY_VERIFICATION_SENTINEL) {
      throw new Error('Invalid sentinel');
    }
  } catch {
    throw new Error('Incorrect vault passphrase. Please try again.');
  }

  return masterKey;
}

export async function rotateVaultPassphrase(
  currentPassphrase: string,
  newPassphrase: string,
  vault: Pick<UserVaultDoc, 'salt' | 'wrappedKey' | 'wrapIv' | 'keyCheck' | 'keyCheckIv'>
): Promise<{
  masterKey: CryptoKey;
  salt: string;
  wrappedKey: string;
  wrapIv: string;
  keyCheck: string;
  keyCheckIv: string;
}> {
  const oldSaltBytes = base64ToBytes(vault.salt);
  const oldWrappingKey = await deriveWrappingKey(currentPassphrase, oldSaltBytes);

  let rawMasterKey: Uint8Array<ArrayBuffer>;
  try {
    rawMasterKey = await aesGcmDecrypt(oldWrappingKey, vault.wrappedKey, vault.wrapIv);
  } catch {
    throw new Error('Current vault passphrase is incorrect.');
  }

  const newSaltBuf = new ArrayBuffer(16);
  const newSaltBytes = new Uint8Array(newSaltBuf);
  crypto.getRandomValues(newSaltBytes);

  const newWrappingKey = await deriveWrappingKey(newPassphrase, newSaltBytes);
  const wrapped = await aesGcmEncrypt(newWrappingKey, rawMasterKey);

  const masterKey = await crypto.subtle.importKey(
    'raw',
    rawMasterKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  rawMasterKey.fill(0);

  // Verify existing sentinel still matches
  const checkBytes = await aesGcmDecrypt(masterKey, vault.keyCheck, vault.keyCheckIv);
  if (new TextDecoder().decode(checkBytes) !== KEY_VERIFICATION_SENTINEL) {
    throw new Error('Vault key integrity check failed.');
  }

  return {
    masterKey,
    salt: bytesToBase64(newSaltBytes),
    wrappedKey: wrapped.ciphertext,
    wrapIv: wrapped.iv,
    keyCheck: vault.keyCheck,
    keyCheckIv: vault.keyCheckIv,
  };
}

export async function encryptEntryPayload(
  masterKey: CryptoKey,
  payload: LedgerEntryPayload
): Promise<{ ciphertext: string; iv: string }> {
  const sanitized: LedgerEntryPayload = {
    title: payload.title.trim().slice(0, BLUEPRINT_CONSTRAINTS.maxTitleLength),
    amount: Math.round(Number(payload.amount) * 100) / 100,
    type: payload.type === 'income' ? 'income' : 'expense',
    category: payload.category.trim().slice(0, BLUEPRINT_CONSTRAINTS.maxCategoryLength),
    date: payload.date,
    notes: payload.notes.trim().slice(0, BLUEPRINT_CONSTRAINTS.maxNotesLength),
    currency: payload.currency,
  };

  const encoded = new TextEncoder().encode(JSON.stringify(sanitized));
  const buf = new ArrayBuffer(encoded.byteLength);
  const bytes = new Uint8Array(buf);
  bytes.set(encoded);

  const encrypted = await aesGcmEncrypt(masterKey, bytes);
  if (encrypted.ciphertext.length > BLUEPRINT_CONSTRAINTS.maxCiphertextLength) {
    throw new Error('Entry payload exceeds maximum encrypted size limit.');
  }
  return encrypted;
}

export async function decryptEntryPayload(
  masterKey: CryptoKey,
  ciphertext: string,
  iv: string
): Promise<LedgerEntryPayload> {
  const decryptedBytes = await aesGcmDecrypt(masterKey, ciphertext, iv);
  const parsed = JSON.parse(new TextDecoder().decode(decryptedBytes)) as Partial<LedgerEntryPayload>;
  return {
    title: typeof parsed.title === 'string' ? parsed.title : 'Untitled Entry',
    amount: typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) ? parsed.amount : 0,
    type: parsed.type === 'income' ? 'income' : 'expense',
    category: typeof parsed.category === 'string' ? parsed.category : 'Other',
    date: typeof parsed.date === 'string' ? parsed.date : new Date().toISOString().slice(0, 10),
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    currency: typeof parsed.currency === 'string' ? parsed.currency : 'USD',
  };
}

export async function encryptForShareLink(
  payload: LedgerEntryPayload,
  ownerName?: string
): Promise<{ ciphertext: string; iv: string; keyFragment: string }> {
  const rawKeyBuf = new ArrayBuffer(32);
  const rawKey = new Uint8Array(rawKeyBuf);
  crypto.getRandomValues(rawKey);

  const shareKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const keyFragment = bytesToBase64Url(rawKey);
  rawKey.fill(0);

  const shareData = {
    ...payload,
    sharedBy: ownerName ? ownerName.slice(0, 60) : undefined,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(shareData));
  const buf = new ArrayBuffer(encoded.byteLength);
  const bytes = new Uint8Array(buf);
  bytes.set(encoded);

  const encrypted = await aesGcmEncrypt(shareKey, bytes);
  return {
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    keyFragment,
  };
}

export async function decryptFromShareLink(
  ciphertext: string,
  iv: string,
  keyFragment: string
): Promise<LedgerEntryPayload & { sharedBy?: string }> {
  const rawKey = base64UrlToBytes(keyFragment);
  const shareKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const decryptedBytes = await aesGcmDecrypt(shareKey, ciphertext, iv);
  const parsed = JSON.parse(new TextDecoder().decode(decryptedBytes)) as Partial<
    LedgerEntryPayload & { sharedBy?: string }
  >;

  return {
    title: typeof parsed.title === 'string' ? parsed.title : 'Shared Entry',
    amount: typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) ? parsed.amount : 0,
    type: parsed.type === 'income' ? 'income' : 'expense',
    category: typeof parsed.category === 'string' ? parsed.category : 'Other',
    date: typeof parsed.date === 'string' ? parsed.date : '',
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    currency: typeof parsed.currency === 'string' ? parsed.currency : 'USD',
    sharedBy: typeof parsed.sharedBy === 'string' ? parsed.sharedBy : undefined,
  };
}

export function generateSecureId(length: number = 22): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const buf = new ArrayBuffer(length);
  const bytes = new Uint8Array(buf);
  crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < length; i += 1) {
    id += alphabet[bytes[i] % alphabet.length];
  }
  return id;
}

// IndexedDB KeyStore for caching non-extractable CryptoKey on trusted devices (works offline!)
function openKeyStoreDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEYSTORE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
        db.createObjectStore(KEYSTORE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveCachedMasterKey(uid: string, key: CryptoKey): Promise<void> {
  try {
    const db = await openKeyStoreDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, 'readwrite');
      tx.objectStore(KEYSTORE_STORE_NAME).put(key, uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore if IndexedDB is blocked in private mode
  }
}

export async function getCachedMasterKey(uid: string): Promise<CryptoKey | null> {
  try {
    const db = await openKeyStoreDB();
    const key = await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, 'readonly');
      const req = tx.objectStore(KEYSTORE_STORE_NAME).get(uid);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return key;
  } catch {
    return null;
  }
}

export async function clearCachedMasterKey(uid: string): Promise<void> {
  try {
    const db = await openKeyStoreDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, 'readwrite');
      tx.objectStore(KEYSTORE_STORE_NAME).delete(uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}
