/// <reference lib="webworker" />
/**
 * Holds the account's signing key off the main thread: the page sends the seed once on unlock
 * and gets back only addresses, previews and signed transactions. Terminating the worker is the lock.
 */
import { initSigner, WalletKey, signTransfer, preview, type TransferRequest } from "@zkorp/spq-wallet-core/signer";

export type Request =
  | { op: "load"; scheme: string; seed: string }
  | { op: "sign"; request: TransferRequest }
  | { op: "preview"; sender: string; request: TransferRequest; createdRecords: number; basePrice: string; balance: string }
  | { op: "faucetAddress"; network: number; index: number; scheme: string }
  | { op: "faucet"; network: number; index: number; scheme: string; request: TransferRequest };

let key: WalletKey | undefined;
const ready = initSigner({ module_or_path: "/signer.wasm" });

self.onmessage = async (e: MessageEvent<{ id: number; req: Request }>) => {
  const { id, req } = e.data;
  try {
    await ready;
    let result: unknown;
    if (req.op === "load") {
      key?.free();
      key = WalletKey.fromSeed(req.scheme, req.seed);
      result = { address: key.address };
    } else if (req.op === "sign") {
      if (!key) throw new Error("locked");
      result = signTransfer(key, req.request);
    } else if (req.op === "preview") {
      result = preview(req.sender, req.request, req.createdRecords, req.basePrice, req.balance);
    } else {
      // Devnet only: the funded accounts' keys are public by design.
      const faucet = WalletKey.funded(BigInt(req.network), req.index, req.scheme);
      result = req.op === "faucetAddress" ? faucet.address : signTransfer(faucet, req.request);
      faucet.free();
    }
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
