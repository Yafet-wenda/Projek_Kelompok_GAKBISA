const EC_PARAMS = { name: "ECDH", namedCurve: "P-256" };
const BACKUP_ITERATIONS = 310_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function backupContext(publicKey) {
  return encoder.encode("gakbisa-e2ee-private-key-v1:" + publicKey);
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function deriveBackupKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: BACKUP_ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function createIdentity(passphrase) {
  const pair = await crypto.subtle.generateKey(EC_PARAMS, true, ["deriveKey", "deriveBits"]);
  const publicKey = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  const privatePkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const backupIv = crypto.getRandomValues(new Uint8Array(12));
  const backupKey = await deriveBackupKey(passphrase, salt);
  const encryptedPrivateKey = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: backupIv, additionalData: backupContext(publicKey) },
    backupKey,
    privatePkcs8,
  );
  const privateKey = await crypto.subtle.importKey("pkcs8", privatePkcs8, EC_PARAMS, false, ["deriveKey", "deriveBits"]);
  privatePkcs8.fill(0);

  return {
    publicKey,
    privateKey,
    encryptedPrivateKey: bytesToBase64(new Uint8Array(encryptedPrivateKey)),
    backupSalt: bytesToBase64(salt),
    backupIv: bytesToBase64(backupIv),
  };
}

export async function restoreIdentity(publicKey, encryptedPrivateKey, backupSalt, backupIv, passphrase) {
  const salt = base64ToBytes(backupSalt);
  const iv = base64ToBytes(backupIv);
  const backupKey = await deriveBackupKey(passphrase, salt);
  const privatePkcs8 = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: backupContext(publicKey) },
    backupKey,
    base64ToBytes(encryptedPrivateKey),
  );
  await crypto.subtle.importKey("raw", base64ToBytes(publicKey), EC_PARAMS, false, []);
  const privateKey = await crypto.subtle.importKey("pkcs8", privatePkcs8, EC_PARAMS, false, ["deriveKey", "deriveBits"]);
  new Uint8Array(privatePkcs8).fill(0);

  const probeBytes = randomRoomKey();
  const probeEnvelope = await wrapRoomKey(publicKey, "identity-check", "identity-check", probeBytes);
  await unwrapRoomKey(privateKey, probeEnvelope);
  return { publicKey, privateKey };
}

export function randomRoomKey() {
  return crypto.getRandomValues(new Uint8Array(32));
}

export async function fingerprintPublicKey(publicKey) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", base64ToBytes(publicKey)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("").match(/.{1,4}/g).join(" ");
}

async function deriveEnvelopeKey(privateKey, publicKey) {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: publicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapRoomKey(recipientPublicKey, userId, recipientKeyId, roomKey) {
  const recipient = await crypto.subtle.importKey("raw", base64ToBytes(recipientPublicKey), EC_PARAMS, false, []);
  const ephemeral = await crypto.subtle.generateKey(EC_PARAMS, true, ["deriveKey", "deriveBits"]);
  const wrappingKey = await deriveEnvelopeKey(ephemeral.privateKey, recipient);
  const ephemeralPublicKey = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedKey = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, roomKey);

  return {
    userId,
    recipientKeyId,
    ephemeralPublicKey: bytesToBase64(ephemeralPublicKey),
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(new Uint8Array(wrappedKey)),
  };
}

export async function unwrapRoomKey(privateKey, envelope) {
  const ephemeral = await crypto.subtle.importKey(
    "raw",
    base64ToBytes(envelope.ephemeralPublicKey),
    EC_PARAMS,
    false,
    [],
  );
  const wrappingKey = await deriveEnvelopeKey(privateKey, ephemeral);
  const rawKey = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
    wrappingKey,
    base64ToBytes(envelope.wrappedKey),
  );
  return crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptText(roomKey, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, roomKey, encoder.encode(text));
  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptText(roomKey, ciphertext, iv) {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    roomKey,
    base64ToBytes(ciphertext),
  );
  return decoder.decode(plaintext);
}

export async function encryptAttachment(roomKey, file, caption = "") {
  const content = new Uint8Array(await file.arrayBuffer());
  const attachment = {
    name: file.name,
    type: file.type || "application/octet-stream",
    content: bytesToBase64(content),
    caption,
  };
  content.fill(0);
  return encryptText(roomKey, JSON.stringify(attachment));
}

export async function decryptAttachment(roomKey, ciphertext, iv) {
  const value = JSON.parse(await decryptText(roomKey, ciphertext, iv));
  if (!value || typeof value.name !== "string" || typeof value.type !== "string"
      || typeof value.content !== "string" || (value.caption != null && typeof value.caption !== "string")) {
    throw new Error("Format lampiran terenkripsi tidak valid.");
  }
  const safeName = value.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "lampiran";
  const content = base64ToBytes(value.content);
  return { name: safeName, type: value.type, content, caption: value.caption || "" };
}
