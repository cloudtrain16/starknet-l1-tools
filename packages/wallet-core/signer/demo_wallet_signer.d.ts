/* tslint:disable */
/* eslint-disable */

/**
 * A devnet account's signing key, held in the browser's memory. This type gives JavaScript the
 * address and the public key and not the signing key, but JavaScript made the key from a seed
 * it holds (or from a funded account's public seed), so the key is no secret from the page.
 * The signer worker keeps every key it loads until the worker ends, so it never calls
 * `free()`; a caller that drops a key early frees it with `free()`.
 */
export class WalletKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The key that `seed_hex` (`0x` and the scheme's seed length in hex, drawn at random by the
     * browser) gives under the scheme named `scheme_name`: an account made in the wallet.
     */
    static fromSeed(scheme_name: string, seed_hex: string): WalletKey;
    /**
     * The key of funded account `index` of the devnet with network id `network`, under the
     * signature scheme its standard names `scheme_name` (for example `SLH-BLAKE2s-128s`).
     */
    static funded(network: bigint, index: number, scheme_name: string): WalletKey;
    /**
     * The transfer `request_json` (a `TransferRequest`) asks for, from this key's account,
     * signed: a `SignedTransfer` as JSON.
     */
    signTransfer(request_json: string): string;
    /**
     * The account's address, `0x` and 64 hex digits.
     */
    readonly address: string;
    /**
     * The public key, `0x` hex.
     */
    readonly publicKey: string;
    /**
     * The signature scheme, as its standard names it.
     */
    readonly scheme: string;
}

/**
 * The most gas one block may use (`ledger_core::BLOCK_GAS_LIMIT`): what the chain panel
 * measures a block's fill against, since the API does not report it.
 */
export function blockGasLimit(): bigint;

/**
 * The transaction `raw_hex` encodes, as a `TransactionView` in JSON.
 */
export function decodeTransaction(raw_hex: string): string;

/**
 * The cost of the transfer `request_json` asks for from `sender`, an account holding
 * `balance`, where `num_created_records` recipients have no record, in a block at
 * `base_price`: a `TransferPreview` as JSON. Amounts are decimal strings.
 */
export function previewTransfer(sender: string, request_json: string, num_created_records: number, base_price: string, balance: string): string;

/**
 * How many bytes a seed of the scheme named `scheme_name` has: what the browser draws for a
 * new account.
 */
export function seedLength(scheme_name: string): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_walletkey_free: (a: number, b: number) => void;
    readonly blockGasLimit: () => bigint;
    readonly decodeTransaction: (a: number, b: number) => [number, number, number, number];
    readonly previewTransfer: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number, number];
    readonly seedLength: (a: number, b: number) => [number, number, number];
    readonly walletkey_address: (a: number) => [number, number];
    readonly walletkey_fromSeed: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly walletkey_funded: (a: bigint, b: number, c: number, d: number) => [number, number, number];
    readonly walletkey_publicKey: (a: number) => [number, number];
    readonly walletkey_scheme: (a: number) => [number, number];
    readonly walletkey_signTransfer: (a: number, b: number, c: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
