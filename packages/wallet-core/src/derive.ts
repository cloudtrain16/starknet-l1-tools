import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { toHex } from "./hex.ts";

/**
 * Devnet phrases: 24 words of the BIP-39 English list over 256 bits of entropy, but the 8-bit
 * checksum is SHA-256 over "spq-devnet" and the entropy instead of over the entropy alone. A real
 * wallet's BIP-39 phrase therefore never validates here (we refuse it explicitly), and a devnet
 * phrase does not open a real wallet.
 */
const TAG = new TextEncoder().encode("spq-devnet");

function checksum(entropy: Uint8Array): number {
  const m = new Uint8Array(TAG.length + entropy.length);
  m.set(TAG);
  m.set(entropy, TAG.length);
  return sha256(m)[0];
}

/** The devnet phrase of 32 bytes of entropy. */
export function encode(entropy: Uint8Array): string {
  let bits = 0n;
  for (const b of entropy) bits = (bits << 8n) | BigInt(b);
  bits = (bits << 8n) | BigInt(checksum(entropy));
  const words: string[] = [];
  for (let i = 23; i >= 0; i--) words.push(wordlist[Number((bits >> BigInt(11 * i)) & 2047n)]);
  return words.join(" ");
}

/** The 32 bytes of entropy of a devnet phrase, or null if a word or the checksum is wrong. */
function decode(words: string[]): Uint8Array | null {
  let bits = 0n;
  for (const w of words) {
    const i = wordlist.indexOf(w);
    if (i < 0) return null;
    bits = (bits << 11n) | BigInt(i);
  }
  const entropy = new Uint8Array(32);
  for (let i = 0; i < 32; i++) entropy[i] = Number((bits >> BigInt(8 * (32 - i))) & 255n);
  return Number(bits & 255n) === checksum(entropy) ? entropy : null;
}

/** A new devnet phrase: 24 words, never one that is also a valid standard BIP-39 phrase. */
export function newMnemonic(): string {
  for (;;) {
    const phrase = encode(crypto.getRandomValues(new Uint8Array(32)));
    if (!validateMnemonic(phrase, wordlist)) return phrase; // 1 in 256 would pass both checksums
  }
}

export const REAL_PHRASE_REFUSED =
  "this is a standard BIP-39 recovery phrase, the kind real wallets use: never type one here. This devnet wallet only takes the phrases it creates";

/** The phrase normalised (lower case, single spaces), or an Error saying why it is not one. */
export function checkMnemonic(phrase: string): string | Error {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (words.length !== 24) return new Error(`expected 24 words, got ${words.length}`);
  const normalised = words.join(" ");
  if (validateMnemonic(normalised, wordlist)) return new Error(REAL_PHRASE_REFUSED);
  return decode(words) ? normalised : new Error("not a devnet phrase (unknown word or bad checksum)");
}

export interface KeyPath {
  /** The network's genesis hash (spq_getNetwork), so each network gets its own key. */
  genesisHash: string;
  /** The signature scheme's name (spq_getNetwork), so two schemes never share a seed. */
  scheme: string;
  /** Account index under the phrase. */
  index: number;
}

/** The salt that names what a seed is for. Changing it changes every address: it is versioned. */
export const DERIVATION_SALT = "zkorp/spq/seed/v0";
/** SLH-DSA-*-128s seeds are 48 bytes (three n=16 values). */
export const SEED_BYTES = 48;

/**
 * The signer seed (0x + 96 hex) for `path`: HKDF-SHA-256 over the phrase's 32 bytes of entropy.
 * The info names the genesis hash, so each network gets its own key (keys are kept separate per network).
 * shortcut: zKorp's own scheme, not a community standard; switch if StarkWare publishes one.
 */
export async function deriveSeed(mnemonic: string, path: KeyPath): Promise<string> {
  const entropy = decode(mnemonic.split(" "));
  if (!entropy) throw new Error("not a devnet phrase");
  const ikm = await crypto.subtle.importKey("raw", entropy as BufferSource, "HKDF", false, ["deriveBits"]);
  const info = new TextEncoder().encode(`${path.genesisHash.toLowerCase()}/${path.scheme}/${path.index}`);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(DERIVATION_SALT), info },
    ikm,
    SEED_BYTES * 8,
  );
  return toHex(new Uint8Array(bits));
}
