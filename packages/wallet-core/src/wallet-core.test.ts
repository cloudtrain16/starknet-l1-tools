import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newMnemonic, checkMnemonic, deriveSeed, SEED_BYTES } from "./derive.ts";
import { sealVault, openVault, WrongPassword } from "./vault.ts";
import { initSignerSync, WalletKey, signTransfer, decodeTransaction } from "./signer.ts";

// BIP-39 test vector: entropy 0x00…00 (32 bytes).
const PHRASE = "abandon ".repeat(23) + "art";
const NET1 = { genesisHash: "0x" + "11".repeat(32), scheme: "SLH-BLAKE2s-128s", index: 0 };

initSignerSync({ module: readFileSync(new URL("../signer/demo_wallet_signer_bg.wasm", import.meta.url)) });

test("phrases: 24 words, checksum checked, normalised", () => {
  const phrase = newMnemonic();
  assert.equal(phrase.split(" ").length, 24);
  assert.equal(checkMnemonic(`  ${phrase.toUpperCase()}  `), phrase);
  assert.match(String(checkMnemonic("abandon ".repeat(24).trim())), /checksum/);
  assert.match(String(checkMnemonic("abandon abandon")), /24 words/);
});

test("derivation is deterministic and pinned", async () => {
  const seed = await deriveSeed(PHRASE, NET1);
  assert.equal(seed.length, 2 + 2 * SEED_BYTES);
  assert.equal(seed, await deriveSeed(PHRASE, { ...NET1, genesisHash: NET1.genesisHash.toUpperCase().replace("0X", "0x") }));
  // Pinned: a change here moves every user's address.
  assert.equal(
    seed,
    // Checked against node:crypto hkdfSync(sha256, 32 zero bytes, salt, info, 48).
    "0x638d6bedb41990f93f70a0a4ddd603a2bce64c937fb8bec3c128ab04fc938d0516b96d1b37e62acbc65bea62a902e742",
  );
});

test("each network, scheme and index gets its own seed", async () => {
  const seeds = await Promise.all([
    deriveSeed(PHRASE, NET1),
    deriveSeed(PHRASE, { ...NET1, genesisHash: "0x" + "22".repeat(32) }),
    deriveSeed(PHRASE, { ...NET1, scheme: "SLH-DSA-SHA2-128s" }),
    deriveSeed(PHRASE, { ...NET1, index: 1 }),
  ]);
  assert.equal(new Set(seeds).size, 4);
});

test("the seed gives a signer key whose address is stable", async () => {
  const key = WalletKey.fromSeed(NET1.scheme, await deriveSeed(PHRASE, NET1));
  assert.match(key.address, /^0x[0-9a-f]{64}$/);
  const again = WalletKey.fromSeed(NET1.scheme, await deriveSeed(PHRASE, NET1));
  assert.equal(key.address, again.address);
  const signed = signTransfer(key, { nonce: 0, price: "10", priority: "2", transfers: [{ recipient: "0x" + "ab".repeat(32), amount: "5" }] });
  const view = JSON.parse(decodeTransaction(signed.raw));
  assert.equal(view.sender, key.address);
  assert.equal(view.signatureVerifies, true);
  assert.equal(signed.transactionBytes, 8017);
});

test("vault: round trip, wrong password, tampering, weak password", async () => {
  const file = await sealVault(PHRASE, "correct horse battery", 1_000);
  assert.ok(!JSON.stringify(file).includes("abandon"));
  assert.equal(await openVault(file, "correct horse battery"), PHRASE);
  await assert.rejects(openVault(file, "correct horse batterz"), WrongPassword);
  const flipped = file.ciphertext.slice(0, -1) + (file.ciphertext.endsWith("0") ? "1" : "0");
  await assert.rejects(openVault({ ...file, ciphertext: flipped }, "correct horse battery"), WrongPassword);
  await assert.rejects(sealVault(PHRASE, "short"), /at least/);
  // A fresh salt and IV each time.
  const other = await sealVault(PHRASE, "correct horse battery", 1_000);
  assert.notEqual(other.ciphertext, file.ciphertext);
});

test("vault uses 600k iterations by default", async () => {
  const file = await sealVault("x", "correct horse battery");
  assert.equal(file.iterations, 600_000);
});
