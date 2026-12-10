# Vendored signer

`devtools/demo-wallet/signer` of https://github.com/starkware-libs/starknet-l1 (Apache-2.0), at commit
`3de81e7` ("fix(verifier): Update FRI params. (#271)"), built with `wasm-pack 0.13.1 --target web --release`
on Rust 1.99.1 (the toolchain upstream pins). Files are wasm-pack's output, unmodified.

| File | SHA-256 |
|---|---|
| `demo_wallet_signer_bg.wasm` | `09cd1c5703ffa3adfbf2d132b473b1106dce915a406d752a8bc93244488f2659` | 

CI checks it against `SHA256SUMS`.

Rebuild (Docker, no local Rust): `sh packages/wallet-core/scripts/build-signer.sh ../starknet-l1`, with the
upstream checkout at the commit above. Bumping the commit means rebuilding, updating this file, and checking
that the derivation tests still give the same addresses.
