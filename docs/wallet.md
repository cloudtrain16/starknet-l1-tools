# Wallet utilisateur zKorp pour Starknet L1 : ce qu'il faut

Base de travail : le signer du wallet de démo amont (`devtools/demo-wallet/signer`, `ledger_core` compilé en
WebAssembly avec wasm-bindgen) et son client d'API (`devtools/demo-wallet/lib/nodeApi.ts`). Le wallet de démo
est un outil de devnet : graines en clair dans `localStorage`, clés de devnet. Ce document dit ce qu'il faut
ajouter pour un wallet utilisateur, avec des mesures prises le 10/12/2026 sur le commit amont `3de81e7`.

## 1. Ce que le signer amont donne déjà

| Fonction (JS) | Rôle |
|---|---|
| `WalletKey.fromSeed(scheme, seedHex)` | clé depuis une graine tirée par le navigateur (`crypto.getRandomValues`) |
| `WalletKey.funded(network, index, scheme)` | clés publiques des comptes financés d'un devnet (à exclure d'un produit) |
| `key.address`, `key.publicKey` | adresse = hash de la clé publique (définition par défaut, 1 clé) |
| `key.signTransfer(json)` | construit, signe et encode une transaction de 1 à 16 transferts : `{hash, raw, bodyBytes, transactionBytes, signingMs}` |
| `previewTransfer(...)` | gas, frais max, frais au prix de base, solde après |
| `decodeTransaction(raw)` | décode et vérifie une transaction (utile pour l'écran de confirmation) |

Le signer réutilise `ledger_core` tel quel : encodage, hash, gas et signatures sont ceux du nœud. C'est le bon
choix pour nous aussi ; ne pas réécrire la crypto en TypeScript.

## 2. Mesures

Signer amont compilé en WebAssembly (`wasm-pack --release`, Rust 1.99.1), exécuté dans Node 24 (V8, un seul
thread) sur la machine de dev (Windows 11, x86-64). Cinq signatures par schéma, transfert à un destinataire.

| Schéma | Graine | Clé publique | Génération de clé | Signature (médiane, min–max) | Transaction signée |
|---|---|---|---|---|---|
| SLH-BLAKE2s-128s (devnet) | 48 o | 32 o | 34 ms | **259 ms** (240–305) | **8 017 o** |
| SLH-DSA-SHA2-128s (FIPS 205) | 48 o | 32 o | 51 ms | **433 ms** (402–452) | **8 017 o** |

- Une transaction d'un transfert : corps 128 o + clé publique 32 o + signature 7 856 o (SLH-DSA « s ») + 1 o de
  schéma. Chaque transfert de plus ajoute 48 o au corps, la signature ne change pas.
- La signature est lente pour une UI (¼ à ½ s par transaction) : elle doit tourner dans un Web Worker (le wallet
  de démo le fait déjà, `lib/signer/signer.worker.ts`). Pas mesuré sur mobile : à faire avant de choisir entre
  web et extension, un téléphone milieu de gamme sera nettement plus lent.
- Le schéma final n'est pas choisi en amont : le wallet doit lire `scheme` dans `spq_getNetwork` et refuser un
  réseau dont il ne connaît pas le schéma.
- SLH-DSA est sans état : signer deux fois avec la même clé ne pose pas de problème (contrairement à XMSS/LMS),
  donc pas de compteur à synchroniser entre appareils.

## 3. Clés : génération et stockage

- **Génération.** Graine de 48 o (`seedLength(scheme)`) tirée par `crypto.getRandomValues`, clé dérivée par
  `fromSeed`. Aujourd'hui une adresse = H(clé publique) : rien à enregistrer on-chain, le premier transfert reçu
  crée le compte (et coûte 20 000 gas à l'envoyeur).
- **Sauvegarde.** Une graine de 48 o ne tient pas dans une phrase BIP-39 de 24 mots (32 o). Proposition :
  phrase de 24 mots = 32 o d'entropie, étirée en 48 o par HKDF-SHA-256 avec un sel qui nomme le schéma
  (`zkorp/spq/slh-128s/v0`). Un index de compte dans le sel donne plusieurs comptes par phrase. À faire valider
  par StarkWare : aucun schéma de dérivation n'est défini en amont, et un autre wallet ne retrouvera pas les
  comptes tant qu'il n'y a pas de standard (voir `api-feedback.md`).
- **Stockage au repos.** Graine chiffrée (AES-GCM, clé dérivée du mot de passe par PBKDF2 ≥ 600 000 itérations
  ou Argon2id en WASM) dans IndexedDB ; jamais en clair dans `localStorage`. Graine en mémoire seulement dans le
  worker de signature, effacée au verrouillage (le signer amont dépend déjà de `zeroize`).
- **Extension.** Même chose dans `chrome.storage.local`, le worker de signature dans l'offscreen document ou le
  service worker ; la page web ne voit jamais la graine.
- **Plus tard (multisig k-of-n).** Le format de compte prévoit plusieurs clés, un gardien, des délais et des
  watchtowers. Le wallet doit garder une liste de clés par compte, pas une seule clé, dès la v1 du modèle de
  données.

## 4. Ce qui manque dans l'API pour un wallet

1. **Historique d'un compte** : aucune méthode. Il faut notre indexeur (`apps/indexer`, `GET /api/account/:addr`)
   ou une méthode `spq_getAccountTransactions` côté nœud.
2. **Frais réels d'une transaction incluse** : le nœud ne rend que le gas total du bloc. Le wallet peut calculer
   le gas *avant* l'envoi (`spq_getAccount(destinataire).exists` donne le nombre de comptes créés), mais pas
   relire ce qu'il a payé. Il faut un reçu (`gas`, `burned`, `priority_fee`) dans `spq_getTransactionStatus`.
3. **Notifications** : pas d'abonnement (WebSocket/SSE) aux nouveaux blocs ni au statut d'une transaction ; le
   wallet doit interroger toutes les secondes.
4. **Estimation de prix** : seul `next_base_price` existe. Rien sur la priorité habituelle ni sur le remplissage
   du pool ; un `spq_getFeeHistory` (base price et priorités des N derniers blocs) suffirait.
5. **Règles de compte** : config du compte (clés, seuil, gardien, délais, watchtowers), transferts retardés en
   attente et alertes ne sont pas lisibles. Rien n'est exécuté par le nœud aujourd'hui, mais le wallet devra
   afficher « ce transfert part dans 24 h, annulable » : il faut une méthode de lecture avant l'activation.
6. **Lecture à une hauteur passée** : `at` n'accepte que le tip ; pas de solde à un bloc donné.
7. **Nœuds publics** : l'API n'est pas authentifiée et n'a pas de limitation ; il nous faut une passerelle (TLS,
   rate-limit, liste de méthodes) devant un nœud `ROLE=api`.

## 5. Proposition de première version (v0.1, devnet/testnet)

> **Fait (devnet seulement)** : `packages/wallet-core` et `apps/wallet`, voir le README. Écarts avec la
> proposition ci-dessous : le coffre est dans `localStorage` (chiffré) plutôt qu'IndexedDB, un seul destinataire
> par envoi dans l'interface (le signer en accepte 16), la phrase est dérivée par HKDF-SHA-256 avec le sel
> `zkorp/spq/seed/v0` et l'info `<genesis_hash>/<schéma>/<index>`. Signature mesurée dans le navigateur
> (Edge headless, worker) : environ 0,5 s entre le clic et l'acceptation par le nœud.

Wallet **web** d'abord (Next.js, comme l'explorer et le wallet de démo), extension ensuite avec le même cœur.

- **Cœur partagé** `packages/wallet-core` : signer amont en WASM (vendu tel quel, version épinglée au commit du
  nœud), worker de signature, coffre chiffré (graine + mot de passe), dérivation 24 mots → graine 48 o,
  construction et aperçu de transaction, client `@zkorp/spq-client`.
- **Écrans** : créer/importer (24 mots), verrouiller/déverrouiller, solde et nonce (`spq_getAccount`), historique
  (indexeur zKorp), envoyer 1 à 16 destinataires avec aperçu du gas et des frais, suivi jusqu'à l'inclusion puis
  `depth ≥ 6` (les reorgs sont fréquents), lien vers l'explorer.
- **Hors v0.1** : multisig, gardien, délais et watchtowers (le nœud ne les exécute pas), Ledger/Keystone
  (aucun firmware ne signe SLH-DSA aujourd'hui), mainnet.
- **Effort estimé** : 3 à 4 semaines pour une personne, dont une semaine pour le coffre et la dérivation, qui
  demandent une revue de sécurité externe avant toute valeur réelle.
