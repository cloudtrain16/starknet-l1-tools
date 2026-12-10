# Starknet L1 node API: real answers

Captured on 2026-12-10 from a local devnet built from `starkware-libs/starknet-l1` at commit
`3de81e7` (`devnet/Dockerfile`, `docker run -p 9545:9545 -e MINERS=2 -e BLOCK_INTERVAL_SECS=5 spq-devnet-local 3`),
API on `http://127.0.0.1:9545/v0`. The transaction submission was signed with the upstream demo-wallet
signer (`devtools/demo-wallet/signer`, built to WebAssembly) from funded account 255.

## What we learned

- **Transport.** JSON-RPC 2.0, `POST /v0`, params by name, batches up to 50 calls. Every answer is HTTP 200,
  errors included; the error is in the body. `GET /health` gives `{"status":"ok","tip_height":2,"peers":4}`.
- **Formats.** Hashes and addresses: `0x` + 64 lowercase hex. Amounts and prices: decimal strings (u128).
  Heights, timestamps (Unix seconds), nonces and gas: JSON numbers.
- **`spq_getNetwork`** gives `api_version` `0.1.0`, `network_id`, `genesis_hash`, the scheme
  (`SLH-BLAKE2s-128s` on the devnet), `block_interval_secs`, `funded_accounts`. `node_commit` is `null` unless the
  build was given `SPQ_NODE_COMMIT`. Nothing about proofs, difficulty, block reward or gas limits.
- **`spq_getTip`** gives the tip and `next_base_price`. No total work, no difficulty, no proven height.
- **`spq_getBlock`** takes `block_id` = hash, height on the current chain, or `"latest"`. The header comes with
  `gas` (block total), `base_price`, `reward_address` (the producer), `tx_list_commitment`, `tx_hashes`;
  `bodies: true` adds the decoded bodies (`sender`, `nonce`, `price`, `priority`, `transfers`, `definition`).
  An unknown hash answers `result: null`, not an error. **Not returned:** the Bitcoin-format AuxPoW seal,
  target/work, the per-transaction gas and fee, the block reward, the signatures and public keys, whether the
  block is covered by a proof.
- **`spq_getAccount`** gives `exists`, `balance`, `nonce`, `pool_tx` and the `tip` it read at. `at` (a block hash)
  pins the read to that tip, and fails with `TIP_MOVED` (code 20) if the tip moved: there is **no historical
  read**. An address never seen answers `exists: false`, balance `0`.
- **`spq_getTransactionStatus`** gives `unknown` / `pool` (+`price_below_base`) / `waiting` / `included`
  (+`block_hash`, `height`, `position`, `depth`, 1 = in the tip). It knows only the current chain and the pool:
  a transaction dropped by a reorg goes back to `unknown` unless the node re-pools it.
- **`spq_submitTransaction`** takes the canonical encoding as hex (8,017 bytes for one transfer, of which about
  7.9 KB is the SLH-DSA signature) and answers `{hash, status}`. Re-submitting the same bytes is idempotent
  (same answer). Malformed bytes give code 1 with a decoder `reason`.
- **Gas checks out.** `gas` of every block we looked at equals the sum of `ledger_core::gas::tx_gas` over its
  transactions: 53,048 for a one-transfer body to an existing record (50,000 signature + 2 × 500 balance
  changes + 128 bytes × 16), plus 20,000 per new record. The indexer relies on that to split fees per
  transaction (`packages/client` `txGas`, `feeSplit`).
- **Unknown method** is `-32601 Method not found`; bad params are `-32602 Invalid params` with a readable
  `data` string. There is no history, no search, no subscription: hence `apps/indexer`.
- **Block reward and priority fees** go to `reward_address`. On the devnet the producers are the addresses
  `0x…01`, `0x…02`, `0x…03` (producer ids), not key hashes.

## Captured requests and answers

Long lists are cut with `…`.

### spq_getNetwork

```json
// request
{"jsonrpc":"2.0","id":1,"method":"spq_getNetwork"}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "api_version": "0.1.0",
    "network_id": 1,
    "genesis_hash": "0xb3259b5ac34debbef3cd7c5bd9298968adcb544dba143137374cbb8eae107b3d",
    "scheme": "SLH-BLAKE2s-128s",
    "tx_format": "transfer",
    "block_interval_secs": 5,
    "max_future_timestamp_secs": 60,
    "funded_accounts": 256,
    "node_commit": null
  }
}
```

### spq_getTip

```json
// request
{"jsonrpc":"2.0","id":2,"method":"spq_getTip"}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 2,
  "result": {
    "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
    "height": 10,
    "timestamp": 1796889738,
    "next_base_price": "1"
  }
}
```

### spq_getBlock (by height, bodies)

```json
// request
{"jsonrpc":"2.0","id":4,"method":"spq_getBlock","params":{"block_id":10,"bodies":true}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 4,
  "result": {
    "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
    "height": 10,
    "parent_hash": "0xd055edf5a9d62ded38a1ca7d4da0e179773da5500f8043b8c8dc017366098d48",
    "timestamp": 1796889738,
    "gas": 371336,
    "base_price": "1",
    "reward_address": "0x0000000000000000000000000000000000000000000000000000000000000001",
    "tx_list_commitment": "0x72d863d1098ae1ba471424286a5bfc0d55ee08439d1fe31bbdd3775c474dd4ca",
    "tx_hashes": [
      "0x5fd1081b7f9cf07b788931d6f3c9d565077ed2c1c704a65d559924f94689b45e",
      "0xd0a9bf5ab6b2d64375fb0fe5884bd825f12bf38e24c6cf45d2a606bb577f0d6b",
      "…"
    ],
    "transactions": [
      {
        "hash": "0x5fd1081b7f9cf07b788931d6f3c9d565077ed2c1c704a65d559924f94689b45e",
        "sender": "0x45e1afccc6a758d7d6a8c0ac7d58c49233f89073837991215e5b4132a18dbebb",
        "nonce": 0,
        "price": "17",
        "priority": "15",
        "transfers": [
          {
            "recipient": "0x8aba2578e83ad395f6cf13be74c0504fee661dcc9ca9c5334e4564aa5ebf5a1b",
            "amount": "34"
          }
        ],
        "definition": null
      },
      {
        "hash": "0xd0a9bf5ab6b2d64375fb0fe5884bd825f12bf38e24c6cf45d2a606bb577f0d6b",
        "sender": "0x38e542c53534491c756021df4e267334c26d16a1bdf02877df886ebe1878a36b",
        "nonce": 0,
        "price": "14",
        "priority": "12",
        "transfers": [
          {
            "recipient": "0x13ee6a3f02e2c7f1963c8e058211db709b81f5e4c1428ad40bbf7396065e43f5",
            "amount": "73"
          }
        ],
        "definition": null
      },
      "… (5 more)"
    ]
  }
}
```

### spq_getBlock (latest, no bodies)

```json
// request
{"jsonrpc":"2.0","id":5,"method":"spq_getBlock","params":{"block_id":"latest"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 5,
  "result": {
    "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
    "height": 10,
    "parent_hash": "0xd055edf5a9d62ded38a1ca7d4da0e179773da5500f8043b8c8dc017366098d48",
    "timestamp": 1796889738,
    "gas": 371336,
    "base_price": "1",
    "reward_address": "0x0000000000000000000000000000000000000000000000000000000000000001",
    "tx_list_commitment": "0x72d863d1098ae1ba471424286a5bfc0d55ee08439d1fe31bbdd3775c474dd4ca",
    "tx_hashes": [
      "0x5fd1081b7f9cf07b788931d6f3c9d565077ed2c1c704a65d559924f94689b45e",
      "0xd0a9bf5ab6b2d64375fb0fe5884bd825f12bf38e24c6cf45d2a606bb577f0d6b",
      "…"
    ]
  }
}
```

### spq_getBlock (genesis)

```json
// request
{"jsonrpc":"2.0","id":6,"method":"spq_getBlock","params":{"block_id":0}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 6,
  "result": {
    "hash": "0xb3259b5ac34debbef3cd7c5bd9298968adcb544dba143137374cbb8eae107b3d",
    "height": 0,
    "parent_hash": "0x0000000000000000000000000000000000000000000000000000000000000000",
    "timestamp": 1762000000,
    "gas": 0,
    "base_price": "1",
    "reward_address": "0x0000000000000000000000000000000000000000000000000000000000000001",
    "tx_list_commitment": "0xf76375b14682bbfd332570cb5fc6038d1443e34e4d0ad901bce97097c58073fc",
    "tx_hashes": []
  }
}
```

### spq_getBlock (unknown hash)

```json
// request
{"jsonrpc":"2.0","id":7,"method":"spq_getBlock","params":{"block_id":"0xabababababababababababababababababababababababababababababababab"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 7,
  "result": null
}
```

### spq_getAccount (funded sender)

```json
// request
{"jsonrpc":"2.0","id":8,"method":"spq_getAccount","params":{"address":"0x45e1afccc6a758d7d6a8c0ac7d58c49233f89073837991215e5b4132a18dbebb"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 8,
  "result": {
    "tip": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10
    },
    "address": "0x45e1afccc6a758d7d6a8c0ac7d58c49233f89073837991215e5b4132a18dbebb",
    "exists": true,
    "balance": "999999999151198",
    "nonce": 1,
    "pool_tx": null
  }
}
```

### spq_getAccount (block producer reward address)

```json
// request
{"jsonrpc":"2.0","id":9,"method":"spq_getAccount","params":{"address":"0x0000000000000000000000000000000000000000000000000000000000000001"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 9,
  "result": {
    "tip": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10
    },
    "address": "0x0000000000000000000000000000000000000000000000000000000000000001",
    "exists": true,
    "balance": "16201040",
    "nonce": 0,
    "pool_tx": null
  }
}
```

### spq_getAccount (never seen)

```json
// request
{"jsonrpc":"2.0","id":10,"method":"spq_getAccount","params":{"address":"0xcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 10,
  "result": {
    "tip": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10
    },
    "address": "0xcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd",
    "exists": false,
    "balance": "0",
    "nonce": 0,
    "pool_tx": null
  }
}
```

### spq_getAccount (at an old tip: TIP_MOVED)

```json
// request
{"jsonrpc":"2.0","id":11,"method":"spq_getAccount","params":{"address":"0x45e1afccc6a758d7d6a8c0ac7d58c49233f89073837991215e5b4132a18dbebb","at":"0xd055edf5a9d62ded38a1ca7d4da0e179773da5500f8043b8c8dc017366098d48"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 11,
  "error": {
    "code": 20,
    "message": "TIP_MOVED",
    "data": {
      "tip": {
        "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
        "height": 10
      }
    }
  }
}
```

### spq_getTransactionStatus (included)

```json
// request
{"jsonrpc":"2.0","id":12,"method":"spq_getTransactionStatus","params":{"hash":"0x5fd1081b7f9cf07b788931d6f3c9d565077ed2c1c704a65d559924f94689b45e"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 12,
  "result": {
    "tip": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10
    },
    "status": "included",
    "block_hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
    "height": 10,
    "position": 0,
    "depth": 1
  }
}
```

### spq_getTransactionStatus (unknown)

```json
// request
{"jsonrpc":"2.0","id":13,"method":"spq_getTransactionStatus","params":{"hash":"0xefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 13,
  "result": {
    "tip": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10
    },
    "status": "unknown"
  }
}
```

### spq_submitTransaction (garbage bytes)

```json
// request
{"jsonrpc":"2.0","id":14,"method":"spq_submitTransaction","params":{"transaction":"0xdeadbeef"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 14,
  "error": {
    "code": 1,
    "message": "MALFORMED_TRANSACTION",
    "data": {
      "reason": "input ended: needed 32 bytes, 4 left"
    }
  }
}
```

### spq_getBlock (bad params)

```json
// request
{"jsonrpc":"2.0","id":15,"method":"spq_getBlock","params":{"block_id":"zz"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 15,
  "error": {
    "code": -32602,
    "message": "Invalid params",
    "data": "block_id: hex must start with 0x at line 1 column 17"
  }
}
```

### unknown method

```json
// request
{"jsonrpc":"2.0","id":16,"method":"spq_getHistory","params":{"address":"0x45e1afccc6a758d7d6a8c0ac7d58c49233f89073837991215e5b4132a18dbebb"}}
// HTTP 200
{
  "jsonrpc": "2.0",
  "id": 16,
  "error": {
    "code": -32601,
    "message": "Method not found"
  }
}
```

### batch of two

```json
// request
[{"jsonrpc":"2.0","id":100,"method":"spq_getTip"},{"jsonrpc":"2.0","id":101,"method":"spq_getBlock","params":{"block_id":1}}]
// HTTP 200
[
  {
    "jsonrpc": "2.0",
    "id": 100,
    "result": {
      "hash": "0x0b2df2aef56db420cf75716dc0302c7131232e370a19381edf689b7886bd1566",
      "height": 10,
      "timestamp": 1796889738,
      "next_base_price": "1"
    }
  },
  {
    "jsonrpc": "2.0",
    "id": 101,
    "result": {
      "hash": "0xf062338370e604def191ba1a8d907dc05c9333e720a969274bb94d0103127c46",
      "height": 1,
      "parent_hash": "0xb3259b5ac34debbef3cd7c5bd9298968adcb544dba143137374cbb8eae107b3d",
      "timestamp": 1796889681,
      "gas": 0,
      "base_price": "1",
      "reward_address": "0x0000000000000000000000000000000000000000000000000000000000000003",
      "tx_list_commitment": "0xf76375b14682bbfd332570cb5fc6038d1443e34e4d0ad901bce97097c58073fc",
      "tx_hashes": []
    }
  }
]
```

### spq_submitTransaction (signed transfer, accepted)

```json
// request (8,017-byte transaction, cut)
{"jsonrpc":"2.0","id":1,"method":"spq_submitTransaction","params":{"transaction":"0x5fffaf9bccfbf9c85217485ec5c907dc0ca36bcd4c57f9a777bf5fae4c1dc31d00000000000000…"}}
// HTTP 200, same answer when the same bytes are sent again
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "hash": "0xc4538adbe2446afe59f3c1ba47d462f21465e0c4dd62a2cbf6705b4cc8ca96e9",
    "status": "pool"
  }
}
```

### spq_getTransactionStatus (in the pool) and spq_getAccount (with pool_tx)

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "tip": { "hash": "0x729e69b079311ef7d4a8d4ba774efe16138c891a1ef07ebb19eb6fae200b84e6", "height": 21 },
    "status": "pool",
    "price_below_base": false
  }
}
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "tip": { "hash": "0x729e69b079311ef7d4a8d4ba774efe16138c891a1ef07ebb19eb6fae200b84e6", "height": 21 },
    "address": "0x5fffaf9bccfbf9c85217485ec5c907dc0ca36bcd4c57f9a777bf5fae4c1dc31d",
    "exists": true,
    "balance": "1000000000000154",
    "nonce": 0,
    "pool_tx": "0xc4538adbe2446afe59f3c1ba47d462f21465e0c4dd62a2cbf6705b4cc8ca96e9"
  }
}
```
