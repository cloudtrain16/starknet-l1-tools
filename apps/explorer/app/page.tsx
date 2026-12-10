import Link from "next/link";
import { indexer } from "@/lib/data";
import { amount, ago, short } from "@/lib/format";
import { AddrLink, BlockLink, ReorgTable } from "./ui";
import { AutoRefresh } from "./AutoRefresh";

export default async function Home({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  // A malformed cursor is ignored rather than passed on (the indexer would refuse it).
  const before = (await searchParams).before?.match(/^\d{1,12}$/)?.[0];
  const [blocks, reorgs] = await Promise.all([
    indexer<any[]>(`blocks?limit=25${before ? `&before=${before}` : ""}`),
    indexer<any[]>("reorgs?limit=5"),
  ]);
  const last = blocks?.at(-1);
  return (
    <>
      {!before && <AutoRefresh />}
      <section className="card">
        <h2>Latest blocks</h2>
        <table>
          <thead>
            <tr>
              <th>Height</th><th>Hash</th><th>Age</th><th className="num">Txs</th><th className="num">Gas</th>
              <th className="num">Base price</th><th className="num">Burned</th><th className="num">Priority fees</th><th>Producer</th>
            </tr>
          </thead>
          <tbody>
            {blocks?.map((b) => (
              <tr key={b.hash}>
                <td><BlockLink hash={b.hash} height={b.height} /></td>
                <td className="mono">{short(b.hash)}</td>
                <td>{ago(b.timestamp)}</td>
                <td className="num">{b.tx_count}</td>
                <td className="num">{amount(String(b.gas))}</td>
                <td className="num">{amount(b.base_price)}</td>
                <td className="num">{amount(b.burned)}</td>
                <td className="num">{b.priority_fees === null ? "n/a" : amount(b.priority_fees)}</td>
                <td><AddrLink address={b.reward_address} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {last && last.height > 0 && <p><Link href={`/?before=${last.height}`}>Older blocks →</Link></p>}
      </section>
      <section className="card">
        <h2>Reorgs seen by the indexer</h2>
        <ReorgTable reorgs={reorgs ?? []} />
      </section>
    </>
  );
}
