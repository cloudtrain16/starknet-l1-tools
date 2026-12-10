"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { SpqClient, RpcError, isHash, type Account, type Hex, type NetworkInfo, type Tip } from "@zkorp/spq-client";
import { newMnemonic, checkMnemonic, deriveSeed, sealVault, openVault, WrongPassword, type VaultFile } from "@zkorp/spq-wallet-core";
import { Signer } from "@/lib/signer";

const RPC_URL = process.env.NEXT_PUBLIC_SPQ_RPC_URL ?? "http://127.0.0.1:9545/v0";
const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "http://127.0.0.1:8787";
const EXPLORER_URL = process.env.NEXT_PUBLIC_EXPLORER_URL ?? "http://localhost:3000";
const VAULT_KEY = "zkorp-wallet:vault:v1";
const AUTO_LOCK_MS = 15 * 60_000;
/** Reorgs are frequent on this chain: a transfer is shown as settled from this depth. */
const SAFE_DEPTH = 6;

const node = new SpqClient(RPC_URL);
const fmt = (a: string | bigint) => String(a).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

function loadVault(): VaultFile | null {
  try {
    const s = localStorage.getItem(VAULT_KEY);
    return s ? (JSON.parse(s) as VaultFile) : null;
  } catch {
    return null;
  }
}

type Sent = { hash: Hex; to: string; amount: string; status: string; depth?: number; height?: number };

export function Wallet() {
  const [net, setNet] = useState<NetworkInfo | null>(null);
  const [netError, setNetError] = useState<string>();
  const [vault, setVault] = useState<VaultFile | null | undefined>(undefined);
  const [address, setAddress] = useState<Hex | null>(null);
  const signer = useRef<Signer | null>(null);

  useEffect(() => {
    setVault(loadVault());
    node.network().then(setNet, (e) => setNetError(`nœud injoignable (${RPC_URL}) : ${e.message}`));
  }, []);

  const lock = useCallback(() => {
    signer.current?.close();
    signer.current = null;
    setAddress(null);
  }, []);

  // Auto-lock after inactivity.
  useEffect(() => {
    if (!address) return;
    let timer = setTimeout(lock, AUTO_LOCK_MS);
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, AUTO_LOCK_MS);
    };
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
    };
  }, [address, lock]);

  /** Derives this network's key from the phrase and hands only the seed to the worker. */
  const unlockWith = async (mnemonic: string) => {
    if (!net) throw new Error("réseau inconnu");
    const seed = await deriveSeed(mnemonic, { genesisHash: net.genesis_hash, scheme: net.scheme, index: 0 });
    const s = new Signer();
    const { address } = await s.call<{ address: Hex }>({ op: "load", scheme: net.scheme, seed });
    signer.current = s;
    setAddress(address);
  };

  return (
    <>
      <div className="devnet-banner" role="alert">DEVNET — pas de fonds réels. Ne mettez rien de valeur dans ce wallet.</div>
      <header className="top">
        <div className="bar">
          <span className="brand">zKorp Wallet · Starknet L1</span>
          <span className="network">
            {net ? <>réseau <b>{net.network_id}</b> · {net.scheme} · genèse <span className="mono">{short(net.genesis_hash)}</span></> : netError ?? "connexion…"}
          </span>
          {address && <button className="secondary" onClick={lock}>Verrouiller</button>}
        </div>
      </header>
      <main>
        {netError && <section className="card error">{netError}</section>}
        {net && !net.funded_accounts && (
          <section className="card error">Ce nœud ne ressemble pas à un devnet (pas de comptes financés) : ce wallet ne sert que sur un devnet.</section>
        )}
        {net && !!net.funded_accounts && vault === null && <Onboard onDone={async (file, m) => { localStorage.setItem(VAULT_KEY, JSON.stringify(file)); setVault(file); await unlockWith(m); }} />}
        {net && !!net.funded_accounts && vault && !address && (
          <Unlock vault={vault} onOpen={unlockWith} onForget={() => { localStorage.removeItem(VAULT_KEY); setVault(null); }} />
        )}
        {net && address && signer.current && <Account net={net} address={address} signer={signer.current} />}
      </main>
    </>
  );
}

function Onboard({ onDone }: { onDone: (file: VaultFile, mnemonic: string) => Promise<void> }) {
  const [mode, setMode] = useState<"create" | "import">("create");
  const [phrase, setPhrase] = useState("");
  const [saved, setSaved] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  useEffect(() => setPhrase(mode === "create" ? newMnemonic() : ""), [mode]);

  const submit = async () => {
    setErr(undefined);
    const m = checkMnemonic(phrase);
    if (m instanceof Error) return setErr(m.message);
    if (pw !== pw2) return setErr("les mots de passe diffèrent");
    setBusy(true);
    try {
      await onDone(await sealVault(m, pw), m);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <section className="card narrow">
      <div className="tabs">
        <button className={mode === "create" ? "" : "secondary"} onClick={() => setMode("create")}>Créer un wallet</button>
        <button className={mode === "import" ? "" : "secondary"} onClick={() => setMode("import")}>Importer 24 mots</button>
      </div>
      {mode === "create" ? (
        <>
          <p>Notez ces 24 mots dans l&apos;ordre. Ils sont la seule sauvegarde de vos comptes, sur tous les réseaux.</p>
          <ol className="words">{phrase.split(" ").map((w, i) => <li key={i}>{w}</li>)}</ol>
          <label><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> J&apos;ai noté la phrase</label>
        </>
      ) : (
        <label>Phrase de 24 mots<textarea rows={4} value={phrase} onChange={(e) => setPhrase(e.target.value)} spellCheck={false} autoComplete="off" /></label>
      )}
      <label>Mot de passe (10 caractères minimum)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
      <label>Confirmer<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>
      {err && <p className="error">{err}</p>}
      <button disabled={busy || (mode === "create" && !saved)} onClick={submit}>{busy ? "Chiffrement…" : "Créer le coffre"}</button>
      <p className="note">La phrase est chiffrée (AES-256-GCM, clé tirée du mot de passe par PBKDF2-SHA-256, 600 000 itérations) et gardée dans ce navigateur uniquement.</p>
    </section>
  );
}

function Unlock({ vault, onOpen, onForget }: { vault: VaultFile; onOpen: (m: string) => Promise<void>; onForget: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(undefined);
    try {
      await onOpen(await openVault(vault, pw));
    } catch (e) {
      setErr(e instanceof WrongPassword ? "mot de passe incorrect" : e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Wallet verrouillé</h2>
      <label>Mot de passe<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" /></label>
      {err && <p className="error">{err}</p>}
      <button disabled={busy}>{busy ? "Ouverture…" : "Déverrouiller"}</button>
      <p className="note">
        Mot de passe perdu ? Seule la phrase de 24 mots permet de retrouver les comptes.{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); if (confirm("Effacer le coffre de ce navigateur ? Sans la phrase, les comptes sont perdus.")) onForget(); }}>Effacer ce wallet</a>
      </p>
    </form>
  );
}

function Account({ net, address, signer }: { net: NetworkInfo; address: Hex; signer: Signer }) {
  const [acc, setAcc] = useState<Account>();
  const [tip, setTip] = useState<Tip>();
  const [history, setHistory] = useState<any[] | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const [faucetMsg, setFaucetMsg] = useState<string>();

  const refresh = useCallback(async () => {
    const [a, t] = await Promise.all([node.account(address), node.tip()]).catch(() => [undefined, undefined]);
    if (a) setAcc(a);
    if (t) setTip(t);
    fetch(`${INDEXER_URL}/api/account/${address}?limit=20`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setHistory(j?.history ?? []), () => setHistory(null));
  }, [address]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [refresh]);

  // Follow every sent transfer until it is deep enough.
  useEffect(() => {
    const open = sent.filter((s) => !(s.status === "included" && (s.depth ?? 0) >= SAFE_DEPTH));
    if (!open.length) return;
    const id = setInterval(async () => {
      const updates = await Promise.all(open.map((s) => node.transactionStatus(s.hash).catch(() => null)));
      setSent((list) =>
        list.map((s) => {
          const u = updates[open.findIndex((o) => o.hash === s.hash)];
          if (!u) return s;
          return { ...s, status: u.status, depth: "depth" in u ? u.depth : undefined, height: "height" in u ? u.height : undefined };
        }),
      );
    }, 2000);
    return () => clearInterval(id);
  }, [sent]);

  const faucet = async () => {
    setFaucetMsg("signature…");
    try {
      const index = Number(process.env.NEXT_PUBLIC_FAUCET_INDEX ?? (net.funded_accounts - 1));
      const t = await node.tip();
      const from = await signer.call<Hex>({ op: "faucetAddress", network: net.network_id, index, scheme: net.scheme });
      const fa = await node.account(from);
      const signed = await signer.call<{ hash: Hex; raw: Hex }>({
        op: "faucet", network: net.network_id, index, scheme: net.scheme,
        request: { nonce: fa.nonce, price: String(BigInt(t.next_base_price) * 2n + 1n), priority: "1", transfers: [{ recipient: address, amount: "1000000000" }] },
      });
      await node.submitTransaction(signed.raw);
      setSent((l) => [{ hash: signed.hash, to: address, amount: "1000000000", status: "pool" }, ...l]);
      setFaucetMsg("1 000 000 000 demandés au faucet du devnet");
    } catch (e) {
      setFaucetMsg(e instanceof RpcError ? `refusé : ${e.codeName ?? e.message}` : String(e));
    }
  };

  return (
    <>
      <section className="card">
        <div className="row">
          <div>
            <div className="note">Compte 0 sur le réseau {net.network_id}</div>
            <div className="mono addr">{address} <button className="link" onClick={() => navigator.clipboard.writeText(address)}>copier</button></div>
          </div>
          <a href={`${EXPLORER_URL}/account/${address}`} target="_blank" rel="noreferrer">Voir dans l&apos;explorer ↗</a>
        </div>
        <div className="balance">{acc ? fmt(acc.balance) : "…"} <span className="unit">unités de base</span></div>
        <div className="note">
          nonce {acc?.nonce ?? "…"} · hauteur {acc?.tip.height ?? "…"}
          {acc?.pool_tx && <> · en attente : <span className="mono">{short(acc.pool_tx)}</span></>}
        </div>
        <p><button className="secondary" onClick={faucet}>Recevoir du faucet devnet</button> <span className="note">{faucetMsg}</span></p>
      </section>
      <div className="grid2">
        <Send net={net} address={address} signer={signer} acc={acc} tip={tip} onSent={(s) => setSent((l) => [s, ...l])} />
        <section className="card">
          <h2>Suivi des envois</h2>
          {sent.length === 0 ? <p className="note">Rien envoyé depuis le déverrouillage.</p> : (
            <table><tbody>{sent.map((s) => (
              <tr key={s.hash}>
                <td><a className="mono" href={`${EXPLORER_URL}/tx/${s.hash}`} target="_blank" rel="noreferrer">{short(s.hash)}</a></td>
                <td className="num">{fmt(s.amount)}</td>
                <td><StatusPill s={s} /></td>
              </tr>
            ))}</tbody></table>
          )}
          <p className="note">Une transaction incluse peut être retirée par un reorg ; elle est considérée sûre à partir de {SAFE_DEPTH} blocs de profondeur.</p>
        </section>
      </div>
      <section className="card">
        <h2>Historique</h2>
        {history === null ? <p className="error">Indexeur injoignable ({INDEXER_URL}) : l&apos;API du nœud ne donne pas d&apos;historique.</p>
          : history.length === 0 ? <p className="note">Aucune transaction indexée pour ce compte.</p> : (
          <table>
            <thead><tr><th>Bloc</th><th>Transaction</th><th></th><th>Contrepartie</th><th className="num">Montant</th><th className="num">Frais</th></tr></thead>
            <tbody>{history.map((h) => (
              <tr key={`${h.hash}-${h.direction}`}>
                <td><a href={`${EXPLORER_URL}/block/${h.height}`} target="_blank" rel="noreferrer">{h.height}</a></td>
                <td><a className="mono" href={`${EXPLORER_URL}/tx/${h.hash}`} target="_blank" rel="noreferrer">{short(h.hash)}</a></td>
                <td>{h.direction === "sent" ? <span className="pill warn">envoi</span> : <span className="pill ok">reçu</span>}</td>
                <td className="mono">{h.direction === "sent" ? `${h.transfer_count} destinataire(s)` : short(h.counterparty)}</td>
                <td className="num">{h.direction === "sent" ? "−" : "+"}{fmt(h.amount)}</td>
                <td className="num">{h.fee_burned === null || h.fee_burned === undefined ? "" : fmt(BigInt(h.fee_burned) + BigInt(h.fee_priority))}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <div className="grid2">
        <section className="card"><h2>Transferts retardés</h2><p className="note">Pas encore exécutés par le nœud : les transferts partent immédiatement.</p></section>
        <section className="card"><h2>Gardien et watchtowers</h2><p className="note">Pas encore exécutés par le nœud. Compte à une clé (1-of-1).</p></section>
      </div>
    </>
  );
}

function StatusPill({ s }: { s: Sent }) {
  if (s.status === "included" && (s.depth ?? 0) >= SAFE_DEPTH) return <span className="pill ok">confirmé · bloc {s.height}</span>;
  if (s.status === "included") return <span className="pill warn">inclus · profondeur {s.depth}/{SAFE_DEPTH}</span>;
  if (s.status === "pool") return <span className="pill warn">dans le pool</span>;
  if (s.status === "waiting") return <span className="pill warn">en attente</span>;
  return <span className="pill bad">inconnu du nœud (reorg ou rejet)</span>;
}

function Send({ net, address, signer, acc, tip, onSent }: { net: NetworkInfo; address: Hex; signer: Signer; acc?: Account; tip?: Tip; onSent: (s: Sent) => void }) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [priority, setPriority] = useState("1");
  const [pv, setPv] = useState<any>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);

  const request = () => {
    const recipient = to.trim().toLowerCase();
    if (!isHash(recipient)) throw new Error("adresse : 0x et 64 chiffres hexadécimaux");
    if (recipient === address) throw new Error("c'est votre propre adresse");
    if (!/^[1-9]\d*$/.test(amount.trim())) throw new Error("montant : un entier positif en unités de base");
    if (!/^\d+$/.test(priority.trim())) throw new Error("priorité : un entier");
    if (!acc || !tip) throw new Error("compte pas encore lu");
    const price = BigInt(tip.next_base_price) * 2n + BigInt(priority);
    return { recipient: recipient as Hex, req: { nonce: acc.nonce, price: String(price), priority: priority.trim(), transfers: [{ recipient, amount: amount.trim() }] } };
  };

  const doPreview = async () => {
    setErr(undefined);
    setPv(undefined);
    try {
      const { recipient, req } = request();
      const exists = (await node.account(recipient)).exists;
      setPv(await signer.call({ op: "preview", sender: address, request: req, createdRecords: exists ? 0 : 1, basePrice: tip!.next_base_price, balance: acc!.balance }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const send = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      const { req } = request();
      const signed = await signer.call<{ hash: Hex; raw: Hex; signingMs: number }>({ op: "sign", request: req });
      const r = await node.submitTransaction(signed.raw);
      onSent({ hash: r.hash, to: req.transfers[0].recipient, amount: req.transfers[0].amount, status: r.status });
      setPv(undefined);
      setAmount("");
    } catch (e) {
      setErr(e instanceof RpcError ? `refusé par le nœud : ${e.codeName ?? e.message}` : e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <section className="card">
      <h2>Envoyer</h2>
      <label>Destinataire<input value={to} onChange={(e) => { setTo(e.target.value); setPv(undefined); }} placeholder="0x…" spellCheck={false} /></label>
      <label>Montant (unités de base)<input value={amount} onChange={(e) => { setAmount(e.target.value); setPv(undefined); }} inputMode="numeric" /></label>
      <label>Priorité par unité de gas (au producteur)<input value={priority} onChange={(e) => { setPriority(e.target.value); setPv(undefined); }} inputMode="numeric" /></label>
      {!pv ? <button onClick={doPreview} disabled={!acc}>Aperçu des frais</button> : (
        <>
          <dl className="kv">
            <dt>Gas</dt><dd>{fmt(String(pv.gas))}</dd>
            <dt>Prix de base actuel</dt><dd>{fmt(tip?.next_base_price ?? "")}</dd>
            <dt>Frais au prix de base</dt><dd>{pv.feeAtBasePrice ? fmt(pv.feeAtBasePrice) : "—"} <span className="note">dont brûlés {pv.burnedAtBasePrice ? fmt(pv.burnedAtBasePrice) : "—"}, au producteur {pv.tipAtBasePrice ? fmt(pv.tipAtBasePrice) : "—"}</span></dd>
            <dt>Frais maximum</dt><dd>{fmt(pv.maxFee)}</dd>
            <dt>Solde après</dt><dd>{pv.balanceAfter ? fmt(pv.balanceAfter) : <span className="error">solde insuffisant</span>}</dd>
          </dl>
          <p><button onClick={send} disabled={busy || !pv.balanceAfter}>{busy ? "Signature (≈ ¼ s)…" : "Signer et envoyer"}</button> <button className="secondary" onClick={() => setPv(undefined)}>Modifier</button></p>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </section>
  );
}
