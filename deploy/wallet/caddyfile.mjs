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

// The same headers on every answer, errors included (handle_errors does not run the site's own).
process.stdout.write(`{
	admin off
	persist_config off
	auto_https off
}

(security_headers) {
	header {
		defer
		Content-Security-Policy "${csp}"
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
		X-Frame-Options DENY
		Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
		Strict-Transport-Security "max-age=31536000"
		Cross-Origin-Opener-Policy same-origin
		-Server
	}
}

:8080 {
	import security_headers
	root * /srv
	try_files {path} {path}.html {path}/index.html
	file_server
	@wasm path *.wasm
	header @wasm Content-Type application/wasm
	handle_errors {
		import security_headers
		respond "{err.status_code} {err.status_text}" {err.status_code}
	}
}
`);
