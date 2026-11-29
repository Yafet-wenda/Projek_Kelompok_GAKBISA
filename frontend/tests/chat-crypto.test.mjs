import assert from "node:assert/strict";
import { test } from "node:test";

const cryptoModule = await import("../js/chat-crypto.js");

test("room keys can be wrapped for a recipient and used for authenticated messages", async () => {
  const sender = await cryptoModule.createIdentity("a sufficiently long passphrase");
  const recipient = await cryptoModule.createIdentity("another sufficiently long passphrase");
  const roomKeyBytes = cryptoModule.randomRoomKey();
  const senderEnvelope = await cryptoModule.wrapRoomKey(sender.publicKey, "user-1", "key-1", roomKeyBytes);
  const recipientEnvelope = await cryptoModule.wrapRoomKey(recipient.publicKey, "user-2", "key-2", roomKeyBytes);
  const senderRoomKey = await cryptoModule.unwrapRoomKey(sender.privateKey, senderEnvelope);
  const recipientRoomKey = await cryptoModule.unwrapRoomKey(recipient.privateKey, recipientEnvelope);
  const encrypted = await cryptoModule.encryptText(senderRoomKey, "Pesan privat");

  assert.equal(await cryptoModule.decryptText(recipientRoomKey, encrypted.ciphertext, encrypted.iv), "Pesan privat");
  assert.equal(sender.privateKey.extractable, false);
  assert.notEqual(
    await cryptoModule.fingerprintPublicKey(sender.publicKey),
    await cryptoModule.fingerprintPublicKey(recipient.publicKey),
  );
  await assert.rejects(cryptoModule.decryptText(recipientRoomKey, encrypted.ciphertext, senderEnvelope.iv));

  const attachment = new Blob(["contoh berkas rahasia"], { type: "text/plain" });
  Object.defineProperty(attachment, "name", { value: "private.txt" });
  const encryptedAttachment = await cryptoModule.encryptAttachment(senderRoomKey, attachment, "keterangan privat");
  const restoredAttachment = await cryptoModule.decryptAttachment(
    recipientRoomKey,
    encryptedAttachment.ciphertext,
    encryptedAttachment.iv,
  );
  assert.equal(restoredAttachment.name, "private.txt");
  assert.equal(restoredAttachment.type, "text/plain");
  assert.equal(restoredAttachment.caption, "keterangan privat");
  assert.equal(new TextDecoder().decode(restoredAttachment.content), "contoh berkas rahasia");
});

test("private-key backup restores the same identity and rejects an incorrect passphrase", async () => {
  const original = await cryptoModule.createIdentity("another long passphrase");
  const restored = await cryptoModule.restoreIdentity(
    original.publicKey,
    original.encryptedPrivateKey,
    original.backupSalt,
    original.backupIv,
    "another long passphrase",
  );
  const roomKeyBytes = cryptoModule.randomRoomKey();
  const envelope = await cryptoModule.wrapRoomKey(original.publicKey, "user-2", "key-2", roomKeyBytes);
  const roomKey = await cryptoModule.unwrapRoomKey(restored.privateKey, envelope);
  const encrypted = await cryptoModule.encryptText(roomKey, "Riwayat dapat dipulihkan");

  assert.equal(await cryptoModule.decryptText(roomKey, encrypted.ciphertext, encrypted.iv), "Riwayat dapat dipulihkan");
  await assert.rejects(cryptoModule.restoreIdentity(
    original.publicKey,
    original.encryptedPrivateKey,
    original.backupSalt,
    original.backupIv,
    "wrong passphrase",
  ));
  const unrelatedIdentity = await cryptoModule.createIdentity("a third long passphrase");
  await assert.rejects(cryptoModule.restoreIdentity(
    unrelatedIdentity.publicKey,
    original.encryptedPrivateKey,
    original.backupSalt,
    original.backupIv,
    "another long passphrase",
  ));
});
