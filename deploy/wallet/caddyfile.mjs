// Writes the wallet's Caddyfile to stdout: a static file server whose CSP allows only this build's
// own inline scripts (by hash), its own files, WebAssembly, and the RPC/indexer origin.
//   node deploy/wallet/caddyfile.mjs <out dir> <rpc url> [indexer url]
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [outDir, rpcUrl, indexerUrl = rpcUrl] = process.argv.slice(2);
if (!outDir || !rpcUrl) throw new Error("usage: caddyfile.mjs <out dir> <rpc url> [indexer url]");

const hashes = new Set();
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".html")) {
      for (const m of readFileSync(p, "utf8").matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
        hashes.add(`'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
      }
    }
  }
};
walk(outDir);

const origins = [...new Set([new URL(rpcUrl).origin, new URL(indexerUrl).origin])].join(" ");
const csp = [
  "default-src 'none'",
  `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(" ")}`,
  "worker-src 'self'",
  `connect-src 'self' ${origins}`,
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

process.stdout.write(`{
\tadmin off
\tpersist_config off
\tauto_https off
}

:8080 {
\troot * /srv
\tfile_server
\ttry_files {path} {path}.html {path}/index.html
\theader {
\t\tContent-Security-Policy "${csp}"
\t\tX-Content-Type-Options nosniff
\t\tReferrer-Policy no-referrer
\t\tX-Frame-Options DENY
\t\tPermissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
\t\tStrict-Transport-Security "max-age=31536000"
\t\tCross-Origin-Opener-Policy same-origin
\t\t-Server
\t}
\t@wasm path *.wasm
\theader @wasm Content-Type application/wasm
}
`);
