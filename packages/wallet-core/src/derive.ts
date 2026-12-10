import { generateMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { toHex } from "./hex.ts";
import { wordlist } from "@scure/bip39/wordlists/english.js";

/** 24 words: 256 bits of entropy. */
export function newMnemonic(): string {
  return generateMnemonic(wordlist, 256);
}

/** The phrase normalised (lower case, single spaces), or an Error saying why it is not one. */
export function checkMnemonic(phrase: string): string | Error {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (words.length !== 24) return new Error(`expected 24 words, got ${words.length}`);
  const normalised = words.join(" ");
  return validateMnemonic(normalised, wordlist) ? normalised : new Error("not a valid phrase (unknown word or bad checksum)");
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
  const entropy = mnemonicToEntropy(mnemonic, wordlist);
  const ikm = await crypto.subtle.importKey("raw", entropy as BufferSource, "HKDF", false, ["deriveBits"]);
  const info = new TextEncoder().encode(`${path.genesisHash.toLowerCase()}/${path.scheme}/${path.index}`);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(DERIVATION_SALT), info },
    ikm,
    SEED_BYTES * 8,
  );
  return toHex(new Uint8Array(bits));
}
