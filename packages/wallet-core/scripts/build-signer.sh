#!/bin/sh
# Rebuilds the vendored signer from an upstream checkout, in Docker (the devnet image has the pinned toolchain).
#   sh packages/wallet-core/scripts/build-signer.sh <path to starknet-l1 checkout>
set -eu
upstream=$(cd "$1" && pwd)
out=$(cd "$(dirname "$0")/../signer" && pwd)
docker run --rm --entrypoint sh -e CARGO_BUILD_JOBS=4 -v "$upstream:/src" -v "$out:/out" \
  -w /src/devtools/demo-wallet spq-devnet-local:latest -c '
    set -e
    apt-get -qq update >/dev/null && apt-get -qq install -y curl >/dev/null
    rustup target add wasm32-unknown-unknown >/dev/null
    curl -sSfL https://github.com/rustwasm/wasm-pack/releases/download/v0.13.1/wasm-pack-v0.13.1-x86_64-unknown-linux-musl.tar.gz | tar xz -C /tmp
    /tmp/wasm-pack-v0.13.1-x86_64-unknown-linux-musl/wasm-pack build signer --target web --release --out-dir /tmp/pkg --no-pack
    cp /tmp/pkg/demo_wallet_signer.js /tmp/pkg/demo_wallet_signer.d.ts /tmp/pkg/demo_wallet_signer_bg.wasm /tmp/pkg/demo_wallet_signer_bg.wasm.d.ts /out/'
sha256sum "$out/demo_wallet_signer_bg.wasm"
