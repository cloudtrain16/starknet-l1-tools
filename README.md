# starknet-l1-tools

Outils zKorp pour [Starknet L1](https://github.com/starkware-libs/starknet-l1) : block explorer, indexeur,
client TypeScript, et la préparation d'un wallet.

| Chemin | Contenu |
|---|---|
| `packages/client` | Client TypeScript typé des six méthodes JSON-RPC du nœud (`spq_*`), batches, erreurs nommées, et le barème de gas du nœud (`txGas`, `feeSplit`). Sans dépendance. |
| `apps/indexer` | Suit la chaîne depuis le tip, gère les reorgs (blocs orphelins conservés et marqués), stocke blocs, transactions, transferts, soldes et reorgs dans SQLite (`node:sqlite`), et sert une API HTTP (`/api/...`). |
| `packages/wallet-core` | Cœur du wallet : phrase de 24 mots → graine 48 o par réseau (HKDF, genèse incluse), coffre chiffré (AES-256-GCM, PBKDF2 600 000), signer amont en WASM épinglé (`signer/SOURCE.md`). |
| `apps/wallet` | Wallet web v0.1, **devnet seulement** : créer/importer, verrouiller, solde, historique (indexeur), envoi avec aperçu des frais, suivi jusqu'à 6 blocs de profondeur, faucet devnet. |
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

4. **Wallet** (devnet seulement, site statique, le navigateur parle directement au nœud et à l'indexeur) :

   ```bash
   npm run dev -w apps/wallet   # http://localhost:3001
   ```

   `NEXT_PUBLIC_SPQ_RPC_URL`, `NEXT_PUBLIC_INDEXER_URL`, `NEXT_PUBLIC_EXPLORER_URL` (défauts locaux),
   `NEXT_PUBLIC_FAUCET_INDEX` (défaut : le dernier compte financé ; lancer le devnet avec
   `-e WALLET_ACCOUNTS=244` pour que la charge du devnet n'y touche pas). `npm run build -w apps/wallet` produit
   `apps/wallet/out/`, à servir à la racine d'un domaine.

5. **Arrêt** : `docker rm -f spq-devnet`, puis Ctrl-C sur l'indexeur, l'explorer et le wallet.

### Voir des reorgs

Sur localhost la propagation est quasi instantanée : un sceau concurrent arrive périmé et les reorgs sont rares
(aucun en 50 blocs avec 2 mineurs). Avec 400 ms de latence entre les processus du devnet, ils deviennent
fréquents (3 en 30 blocs) et durent assez longtemps pour que l'indexeur (`POLL_MS=200`) les voie :

```bash
docker run -d --name spq-devnet --cap-add NET_ADMIN -p 9545:9545 \
  -e MINERS=3 -e BLOCK_INTERVAL_SECS=3 -e DIFFICULTY=8000000 -e WALLET_ACCOUNTS=244 spq-devnet-local 3
docker exec -u 0 spq-devnet sh -c 'apt-get -qq update && apt-get -qq install -y iproute2 && tc qdisc add dev lo root netem delay 400ms'
```

## Captures

| | |
|---|---|
| ![Derniers blocs](docs/screenshots/home.png) | ![Bloc orphelin](docs/screenshots/block-orphaned.png) |
| ![Transaction déplacée par un reorg](docs/screenshots/tx.png) | ![Compte](docs/screenshots/account.png) |

## Wallet

| | |
|---|---|
| ![Création](docs/screenshots/wallet-1-create.png) | ![Aperçu des frais](docs/screenshots/wallet-3-preview.png) |
| ![Envoi confirmé et historique](docs/screenshots/wallet-4-confirmed.png) | ![Verrouillé](docs/screenshots/wallet-5-locked.png) |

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

## Licence

Apache 2.0, voir [`LICENSE`](LICENSE). Le nœud et le signer dont dépendent ces outils viennent de
[starkware-libs/starknet-l1](https://github.com/starkware-libs/starknet-l1), également sous Apache 2.0.
