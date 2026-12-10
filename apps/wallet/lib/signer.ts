import type { Request } from "./signer.worker";

/** The signer worker, request/response by id. `close()` drops the key with the worker. */
export class Signer {
  private worker = new Worker(new URL("./signer.worker.ts", import.meta.url), { type: "module" });
  private next = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.error !== undefined) p?.reject(new Error(e.data.error));
      else p?.resolve(e.data.result);
    };
  }

  call<T = any>(req: Request): Promise<T> {
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, req });
    });
  }

  close() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error("locked"));
    this.pending.clear();
  }
}
