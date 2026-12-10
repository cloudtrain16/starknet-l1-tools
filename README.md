# starknet-l1-tools

Outils zKorp pour [Starknet L1](https://github.com/starkware-libs/starknet-l1) : block explorer, indexeur,
client TypeScript, et la préparation d'un wallet.

| Chemin | Contenu |
|---|---|
| `packages/client` | Client TypeScript typé des six méthodes JSON-RPC du nœud (`spq_*`), batches, erreurs nommées, et le barème de gas du nœud (`txGas`, `feeSplit`). Sans dépendance. |
| `apps/indexer` | Suit la chaîne depuis le tip, gère les reorgs (blocs orphelins conservés et marqués), stocke blocs, transactions, transferts, soldes et reorgs dans SQLite (`node:sqlite`), et sert une API HTTP (`/api/...`). |
| `apps/explorer` | Explorer Next.js : derniers blocs, bloc, transaction, compte avec historique, recherche hauteur/hash/adresse, bandeau réseau, reorgs vus. |
| `devnet/Dockerfile` | Image du devnet amont (`scripts/devnet.sh` tel quel, API exposée sur `0.0.0.0:9545`). |
| `docs/rpc-notes.md` | Réponses réelles de chaque méthode RPC, relevées sur un devnet. |
| `docs/wallet.md` | Ce qu'il faut pour un wallet utilisateur zKorp, avec mesures du signer amont. |
| `docs/api-feedback.md` | Les manques de l'API, en anglais, prêts pour le forum. |

## Prérequis

- Node 24 ou plus (TypeScript exécuté directement, `node:sqlite` intégré). `npm install` à la racine.
- Un nœud Starknet L1 avec `--api-listen`. Sans Rust en local, Docker suffit (ci-dessous).

## Lancer le tout contre un devnet

1. **Devnet** (build release du nœud dans Docker, une dizaine de minutes la première fois ; le dépôt amont est
   cloné à côté, pas dans ce dépôt) :

   ```bash
   git clone https://github.com/starkware-libs/starknet-l1 ../starknet-l1
   docker build -f devnet/Dockerfile -t spq-devnet-local ../starknet-l1
   docker run -d --name spq-devnet -p 9545:9545 spq-devnet-local 3
   curl -s -H 'Content-Type: application/json' http://127.0.0.1:9545/v0 -d '{"jsonrpc":"2.0","id":1,"method":"spq_getTip"}'
   ```

   Variables de `scripts/devnet.sh` passées par `-e` : `MINERS`, `BLOCK_INTERVAL_SECS`, `DIFFICULTY`,
   `WALLET_ACCOUNTS`… Avec Rust installé, `API_PORT=9545 scripts/devnet.sh 3` dans le dépôt amont fait la même chose.

2. **Indexeur** :

   ```bash
   npm start -w apps/indexer
   ```

   | Variable | Défaut |
   |---|---|
   | `SPQ_RPC_URL` | `http://127.0.0.1:9545/v0` |
   | `INDEXER_DB` | `indexer.db` |
   | `INDEXER_PORT` | `8787` |
   | `START_HEIGHT` | `0` (hauteur où commencer sur une base vide) |
   | `POLL_MS` | `1000` |

   API : `GET /api/status`, `/api/blocks?limit=&before=`, `/api/block/:hauteur|:hash`, `/api/tx/:hash`,
   `/api/account/:adresse?limit=&before=`, `/api/reorgs`, `/api/search?q=`.

3. **Explorer** :

   ```bash
   npm run build -w apps/explorer && npm start -w apps/explorer   # http://localhost:3000
   ```

   `SPQ_RPC_URL` et `INDEXER_URL` (défaut `http://127.0.0.1:8787`) sont lus côté serveur : le navigateur
   n'appelle ni le nœud ni l'indexeur.

4. **Arrêt** : `docker rm -f spq-devnet`, puis Ctrl-C sur l'indexeur et l'explorer.

## Tests

```bash
npm test          # client, indexeur (dont reorgs), formatage de l'explorer
npm run typecheck
```

## Ce que l'explorer montre, et ce qu'il ne peut pas encore montrer

- Frais brûlés par bloc (gas × prix de base, exact). Frais brûlés et de priorité par transaction : calculés avec
  le barème du nœud, affichés seulement quand la somme retombe exactement sur le gas du bloc, sinon « n/a ».
- Reorgs vus par l'indexeur, blocs et transactions orphelins, blocs concurrents à une même hauteur.
- Pas exposés par l'API, donc affichés comme tels : sceau AuxPoW Bitcoin, travail, hauteur prouvée, signatures.
- Transferts retardés, alertes de watchtower et règles de compte : emplacement prévu sur la page compte, pas
  encore exécutés par le nœud.

Détails et demandes à StarkWare : `docs/api-feedback.md`.
