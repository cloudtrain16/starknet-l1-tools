import { notFound } from "next/navigation";
import { isHash, type Hex } from "@zkorp/spq-client";
import { indexer, maybe, node } from "@/lib/data";
import { amount, utc } from "@/lib/format";
import { AddrLink, BlockLink, Canonical, Fee, NotExposed } from "../../ui";

function StatusPill({ s }: { s: any }) {
  if (!s) return <span className="pill muted">node unreachable</span>;
  if (s.status === "included") return <span className="pill ok">included · depth {s.depth}</span>;
  if (s.status === "pool") return <span className="pill warn">in pool{s.price_below_base ? " · price below base price" : ""}</span>;
  if (s.status === "waiting") return <span className="pill warn">waiting beside the pool</span>;
  return <span className="pill muted">unknown to the node</span>;
}

export default async function TxPage({ params }: { params: Promise<{ hash: string }> }) {
  const hash = (await params).hash.toLowerCase();
  if (!isHash(hash)) notFound();
  const [t, status] = await Promise.all([indexer<any>(`tx/${hash}`), maybe(node.transactionStatus(hash as Hex))]);
  if (!t && (!status || status.status === "unknown")) notFound();
  return (
    <>
      <section className="card">
        <h1>Transaction</h1>
        <dl className="kv">
          <dt>Hash</dt><dd className="mono">{hash}</dd>
          <dt>Status (node)</dt><dd><StatusPill s={status} /></dd>
          {t && (
            <>
              <dt>Block</dt><dd><BlockLink hash={t.block_hash} height={t.height} /> <Canonical canonical={t.canonical} /> · position {t.position}</dd>
              <dt>Time</dt><dd>{utc(t.timestamp)}</dd>
              <dt>From</dt><dd><AddrLink address={t.sender} /></dd>
              <dt>Nonce</dt><dd>{t.nonce}</dd>
              <dt>Amount sent</dt><dd>{amount(t.total_amount)}</dd>
              <dt>Max price / priority</dt><dd>{amount(t.price)} / {amount(t.priority)} per gas</dd>
              <dt>Base price in block</dt><dd>{amount(t.base_price)} per gas</dd>
              <dt>Gas</dt><dd>{t.gas === null ? <>n/a <span className="note">(at least {amount(String(t.min_gas))})</span></> : amount(String(t.gas))}</dd>
              <dt>Fee burned</dt><dd><Fee value={t.fee_burned} /></dd>
              <dt>Priority fee (producer)</dt><dd><Fee value={t.fee_priority} /></dd>
              <dt>Account definition change</dt><dd>{t.definition ?? "none"}</dd>
              <dt>Execution</dt><dd>immediate <span className="note">(delayed transfers are not run by the node yet)</span></dd>
              <dt>Signature</dt><dd><NotExposed what="public key and signature" /></dd>
            </>
          )}
        </dl>
        {t && t.inclusions.length > 1 && (
          <p>
            Seen in {t.inclusions.length} blocks across reorgs:{" "}
            {t.inclusions.map((i: any) => (
              <span key={i.block_hash}><BlockLink hash={i.block_hash} height={i.height} /> <Canonical canonical={i.canonical} />{" "}</span>
            ))}
          </p>
        )}
      </section>
      {t && (
        <section className="card">
          <h2>Transfers</h2>
          <table>
            <thead><tr><th>#</th><th>To</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {t.transfers.map((x: any) => (
                <tr key={x.idx}><td>{x.idx}</td><td><AddrLink address={x.recipient} /></td><td className="num">{amount(x.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
