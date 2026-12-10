import Link from "next/link";
import { notFound } from "next/navigation";
import { isHash, type Hex } from "@zkorp/spq-client";
import { indexer, maybe, node } from "@/lib/data";
import { amount, ago } from "@/lib/format";
import { AddrLink, Fee, TxLink } from "../../ui";

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>;
  searchParams: Promise<{ before?: string }>;
}) {
  const address = (await params).address.toLowerCase();
  // A malformed cursor is ignored rather than passed on (the indexer would refuse it).
  const before = (await searchParams).before?.match(/^\d{1,12}$/)?.[0];
  if (!isHash(address)) notFound();
  const [live, idx] = await Promise.all([
    maybe(node.account(address as Hex)),
    indexer<any>(`account/${address}?limit=50${before ? `&before=${before}` : ""}`),
  ]);
  const history: any[] = idx?.history ?? [];
  const last = history.at(-1);
  return (
    <>
      <section className="card">
        <h1>Account</h1>
        <dl className="kv">
          <dt>Address</dt><dd className="mono">{address}</dd>
          {live ? (
            <>
              <dt>Balance</dt><dd><b>{amount(live.balance)}</b> <span className="note">at height {live.tip.height}, read from the node</span></dd>
              <dt>Nonce</dt><dd>{live.nonce}</dd>
              <dt>Record</dt><dd>{live.exists ? "exists" : <span className="pill muted">no record (never received anything)</span>}</dd>
              <dt>Pending</dt><dd>{live.pool_tx ? <TxLink hash={live.pool_tx} /> : "nothing in the pool"}</dd>
            </>
          ) : (
            <><dt>Balance</dt><dd><span className="pill bad">node unreachable</span></dd></>
          )}
          {idx?.rewards?.blocks > 0 && (
            <><dt>Blocks produced</dt><dd>{idx.rewards.blocks} (last at <Link href={`/block/${idx.rewards.last_height}`}>{idx.rewards.last_height}</Link>)</dd></>
          )}
        </dl>
      </section>
      <div className="grid2">
        <section className="card">
          <h2>Delayed transfers</h2>
          <p className="note">Not run by the node yet: transfers execute at once. This account&apos;s queue will show here.</p>
        </section>
        <section className="card">
          <h2>Watchtower alerts &amp; account rules</h2>
          <p className="note">Not run by the node yet: no delays, guardian or watchtower apply. Alerts and the account&apos;s config will show here.</p>
        </section>
      </div>
      <section className="card">
        <h2>History</h2>
        {history.length === 0 ? (
          <p className="note">No transaction indexed for this address.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Block</th><th>Age</th><th>Transaction</th><th></th><th>Counterparty</th><th className="num">Amount</th><th className="num">Fee paid</th></tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={`${h.hash}-${h.direction}`}>
                  <td><Link href={`/block/${h.height}`}>{h.height}</Link></td>
                  <td>{ago(h.timestamp)}</td>
                  <td><TxLink hash={h.hash} /></td>
                  <td>{h.direction === "sent" ? <span className="pill warn">out</span> : <span className="pill ok">in</span>}</td>
                  <td>{h.direction === "sent" ? `${h.transfer_count} recipient(s)` : <AddrLink address={h.counterparty} />}</td>
                  <td className="num">{h.direction === "sent" ? "−" : "+"}{amount(h.amount)}</td>
                  <td className="num">{h.direction === "sent" ? <Fee value={h.fee_burned === null ? null : String(BigInt(h.fee_burned) + BigInt(h.fee_priority))} /> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {history.length === 50 && last && <p><Link href={`/account/${address}?before=${last.height}`}>Older →</Link></p>}
        {idx?.rewards?.blocks > 0 && <p className="note">Block rewards and priority fees received as producer are not listed as transactions.</p>}
      </section>
    </>
  );
}

