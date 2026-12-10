/**
 * The upstream demo-wallet signer (`ledger_core` in WebAssembly), vendored in ../signer and
 * pinned: see ../signer/SOURCE.md. Signing takes 250 to 450 ms: call it from a Web Worker in a page.
 */
import init, { initSync, WalletKey, previewTransfer, seedLength, decodeTransaction } from "../signer/demo_wallet_signer.js";

export { WalletKey, previewTransfer, seedLength, decodeTransaction };
/** Loads the module from a URL or a response (browser) or from its bytes (`initSync`, Node). */
export { init as initSigner, initSync as initSignerSync };

export interface TransferRequest {
  nonce: number;
  price: string;
  priority: string;
  transfers: { recipient: string; amount: string }[];
}

export interface SignedTransfer {
  hash: string;
  raw: string;
  bodyBytes: number;
  transactionBytes: number;
  signingMs: number;
}

export interface TransferPreview {
  bodyBytes: number;
  gas: number;
  totalAmount: string;
  maxFee: string;
  feeAtBasePrice: string | null;
  burnedAtBasePrice: string | null;
  tipAtBasePrice: string | null;
  balanceAfter: string | null;
}

export function signTransfer(key: WalletKey, request: TransferRequest): SignedTransfer {
  return JSON.parse(key.signTransfer(JSON.stringify(request)));
}

export function preview(sender: string, request: TransferRequest, createdRecords: number, basePrice: string, balance: string): TransferPreview {
  return JSON.parse(previewTransfer(sender, JSON.stringify(request), createdRecords, basePrice, balance));
}
