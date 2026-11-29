import { api } from "./api.js";
import { currentUser } from "./auth.js";

const DB_NAME = "gakbisa-chat-crypto";
const DB_VERSION = 1;
const USER_STORE = "user-keys";
const ROOM_STORE = "room-keys";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const roomKeyCache = new Map();

export class KeyBackupRequired extends Error {
  constructor(key) {
    super("Kunci privat chat perlu dipulihkan dari cadangan sebelum riwayat E2EE dapat dibuka.");
    this.key = key;
  }
}

export class PartnerKeyMissing extends Error {
  constructor(names = []) {
    super(names.length ? `Chat menunggu aktivasi kunci E2EE: ${names.join(", ")}.` : "Chat menunggu aktivasi kunci E2EE partner.");
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(USER_STORE)) db.createObjectStore(USER_STORE, { keyPath: "userId" });
      if (!db.objectStoreNames.contains(ROOM_STORE)) db.createObjectStore(ROOM_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Penyimpanan kunci lokal tidak dapat dibuka di browser ini."));
  });
}

async function storeValue(storeName, mode, operation) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = operation(store);
      if (request) {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      } else {
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      }
    });
  } finally { db.close(); }
}

const getUserRecord = (userId) => storeValue(USER_STORE, "readonly", (store) => store.get(userId));
const putUserRecord = (record) => storeValue(USER_STORE, "readwrite", (store) => store.put(record));
const getLocalRoomKey = (id) => storeValue(ROOM_STORE, "readonly", (store) => store.get(id));
const putLocalRoomKey = (record) => storeValue(ROOM_STORE, "readwrite", (store) => store.put(record));

function toBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const publicJwkString = (jwk) => JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true, key_ops: [] });
const roomRecordId = (roomId, version) => `${roomId}:${version}`;

export async function ensureUserIdentity(userId) {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) throw new Error("Browser ini belum mendukung Web Crypto dan IndexedDB untuk chat E2EE.");
  let local = await getUserRecord(userId);
  let remote = null;
  try { remote = await api("/api/chat/keys/me", { cache: false }); }
  catch (error) { if (error.status !== 404) throw error; }

  if (local) {
    const localPublic = publicJwkString(local.publicJwk);
    if (remote && remote.publicKey !== localPublic) throw new KeyBackupRequired(remote);
    if (!remote) remote = await api("/api/chat/keys", { method: "POST", body: { publicKey: localPublic } });
    local.keyId = remote.keyId;
    await putUserRecord(local);
    return { ...local, keyId: remote.keyId };
  }

  if (remote) throw new KeyBackupRequired(remote);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const record = { userId, privateKey: pair.privateKey, publicJwk, keyId: null, createdAt: Date.now() };
  const registered = await api("/api/chat/keys", { method: "POST", body: { publicKey: publicJwkString(publicJwk) } });
  record.keyId = registered.keyId;
  await putUserRecord(record);
  return record;
}

export async function createPrivateKeyBackup(userId, passphrase) {
  if (!passphrase || passphrase.length < 10) throw new Error("Passphrase cadangan minimal 10 karakter.");
  const local = await getUserRecord(userId);
  if (!local) throw new Error("Kunci chat belum tersedia di perangkat ini.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const backupKey = await deriveBackupKey(passphrase, salt);
  const privateJwk = await crypto.subtle.exportKey("jwk", local.privateKey);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, backupKey, encoder.encode(JSON.stringify(privateJwk)));
  const saved = await api("/api/chat/keys", { method: "POST", body: {
    publicKey: publicJwkString(local.publicJwk), encryptedPrivateKey: toBase64(ciphertext),
    backupSalt: toBase64(salt), backupIv: toBase64(iv),
  } });
  local.keyId = saved.keyId;
  await putUserRecord(local);
  return true;
}

export async function restorePrivateKey(userId, passphrase, keyDto = null) {
  if (!passphrase) throw new Error("Masukkan passphrase cadangan.");
  const remote = keyDto || await api("/api/chat/keys/me", { cache: false });
  if (!remote.encryptedPrivateKey || !remote.backupSalt || !remote.backupIv) throw new Error("Cadangan privat belum tersedia untuk kunci ini.");
  try {
    const salt = fromBase64(remote.backupSalt);
    const iv = fromBase64(remote.backupIv);
    const backupKey = await deriveBackupKey(passphrase, salt);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, backupKey, fromBase64(remote.encryptedPrivateKey));
    const privateJwk = JSON.parse(decoder.decode(plaintext));
    const publicJwk = JSON.parse(remote.publicKey);
    if (privateJwk.x !== publicJwk.x || privateJwk.y !== publicJwk.y || !privateJwk.d) throw new Error("Kunci tidak cocok");
    const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const record = { userId, privateKey, publicJwk, keyId: remote.keyId, createdAt: Date.now() };
    await putUserRecord(record);
    return record;
  } catch {
    throw new Error("Passphrase salah atau cadangan kunci rusak.");
  }
}

async function deriveBackupKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" }, material,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function getRoomKey(roomId, version, userId) {
  const recordId = roomRecordId(roomId, version);
  if (roomKeyCache.has(recordId)) return roomKeyCache.get(recordId);
  const local = await getLocalRoomKey(recordId);
  if (local?.key) { roomKeyCache.set(recordId, local.key); return local.key; }
  const identity = await ensureUserIdentity(userId);
  const wrappedKeys = await api(`/api/chat/rooms/${roomId}/keys`, { cache: false });
  const wrapped = wrappedKeys.find((item) => item.keyVersion === version);
  if (!wrapped) return null;
  const key = await unwrapRoomKey(identity.privateKey, wrapped, roomId, version);
  roomKeyCache.set(recordId, key);
  await putLocalRoomKey({ id: recordId, key, savedAt: Date.now() });
  return key;
}

export async function ensureRoomKey(room, memberList, userId) {
  await ensureUserIdentity(userId);
  const existing = await getRoomKey(room.id, room.currentKeyVersion, userId);
  if (existing) return existing;
  const users = memberList.map((member) => member.userId);
  const publicKeys = await activePublicKeys(users);
  const missing = memberList.filter((member) => !publicKeys.has(member.userId));
  if (missing.length) throw new PartnerKeyMissing(missing.map((member) => member.fullName));
  const prepared = await prepareRoomKey(room.id, room.currentKeyVersion, memberList.map((m) => m.userId), publicKeys);
  try {
    await api(`/api/chat/rooms/${room.id}/keys`, { method: "POST", body: { keyVersion: room.currentKeyVersion, wrappedKeys: prepared.wrappedKeys } });
    await rememberRoomKey(room.id, room.currentKeyVersion, prepared.key);
    return prepared.key;
  } catch (error) {
    const raced = await getRoomKey(room.id, room.currentKeyVersion, userId).catch(() => null);
    if (raced) return raced;
    throw error;
  }
}

export async function prepareRoomKey(roomId, version, userIds, providedPublicKeys = null) {
  const roomKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const publicKeys = providedPublicKeys || await activePublicKeys(userIds);
  const missing = userIds.filter((id) => !publicKeys.has(id));
  if (missing.length) throw new PartnerKeyMissing(missing);
  const wrappedKeys = [];
  for (const userId of userIds) {
    const recipient = publicKeys.get(userId);
    const wrapped = await wrapRoomKey(roomKey, recipient.publicKey, roomId, version, recipient.keyId);
    wrappedKeys.push({ userId, recipientKeyId: recipient.keyId, ...wrapped });
  }
  return { key: roomKey, wrappedKeys };
}

export async function rememberRoomKey(roomId, version, key) {
  const id = roomRecordId(roomId, version);
  roomKeyCache.set(id, key);
  await putLocalRoomKey({ id, key, savedAt: Date.now() });
}

async function activePublicKeys(userIds) {
  const uniqueIds = [...new Set(userIds)];
  if (!uniqueIds.length) return new Map();
  const me = currentUser()?.id;
  const otherIds = uniqueIds.filter((id) => id !== me);
  const rows = otherIds.length
    ? await api("/api/chat/keys/users", { query: { ids: otherIds.join(",") }, cache: false })
    : [];
  const result = new Map();
  for (const row of rows) result.set(row.userId, { keyId: row.keyId, publicKey: JSON.parse(row.publicKey) });
  if (uniqueIds.includes(me)) {
    const local = await getUserRecord(me);
    if (local?.keyId && local.publicJwk) result.set(me, { keyId: local.keyId, publicKey: local.publicJwk });
  }
  return result;
}

async function wrapRoomKey(roomKey, recipientJwk, roomId, version, recipientKeyId) {
  const recipient = await crypto.subtle.importKey("jwk", recipientJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const sharedBits = await crypto.subtle.deriveBits({ name: "ECDH", public: recipient }, ephemeral.privateKey, 256);
  const wrappingKey = await deriveWrappingKey(sharedBits, roomId, version, recipientKeyId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const rawKey = await crypto.subtle.exportKey("raw", roomKey);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, rawKey);
  const ephemeralPublicKey = await crypto.subtle.exportKey("jwk", ephemeral.publicKey);
  return { ephemeralPublicKey: JSON.stringify(ephemeralPublicKey), iv: toBase64(iv), wrappedKey: toBase64(ciphertext) };
}

async function unwrapRoomKey(privateKey, wrapped, roomId, version) {
  try {
    const ephemeralJwk = JSON.parse(wrapped.ephemeralPublicKey);
    const ephemeralPublicKey = await crypto.subtle.importKey("jwk", ephemeralJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const sharedBits = await crypto.subtle.deriveBits({ name: "ECDH", public: ephemeralPublicKey }, privateKey, 256);
    const wrappingKey = await deriveWrappingKey(sharedBits, roomId, version, wrapped.recipientKeyId);
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(wrapped.iv) }, wrappingKey, fromBase64(wrapped.wrappedKey));
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  } catch {
    throw new Error("Kunci ruang tidak dapat dibuka. Pulihkan kunci privat atau minta partner membungkus ulang kunci.");
  }
}

async function deriveWrappingKey(sharedBits, roomId, version, recipientKeyId) {
  const material = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const info = encoder.encode(`gakbisa-chat-room:${roomId}:${version}:${recipientKeyId}`);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info }, material,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptText(roomKey, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, roomKey, encoder.encode(plaintext));
  return { ciphertext: toBase64(ciphertext), iv: toBase64(iv) };
}

export async function decryptText(roomKey, ciphertext, iv) {
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, roomKey, fromBase64(ciphertext));
  return decoder.decode(plaintext);
}

export async function encryptFile(roomKey, file) {
  if (file.size > 10 * 1024 * 1024) throw new Error("Ukuran lampiran maksimal 10 MB.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, roomKey, await file.arrayBuffer());
  return { bytes: new Blob([encrypted], { type: "application/octet-stream" }), iv: toBase64(iv) };
}

export async function decryptFile(roomKey, bytes, iv, type) {
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, roomKey, await bytes.arrayBuffer());
  return new Blob([decrypted], { type: type || "application/octet-stream" });
}

export function encodeBase64(bytes) { return toBase64(bytes); }
export function decodeBase64(value) { return fromBase64(value); }

export async function decryptMessage(message, userId) {
  if (!message.encrypted) return message.content || "";
  const key = await getRoomKey(message.roomId, message.keyVersion, userId);
  if (!key) throw new Error("Kunci untuk versi pesan ini belum tersedia.");
  return decryptText(key, message.ciphertext, message.iv);
}
