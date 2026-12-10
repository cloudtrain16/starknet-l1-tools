import { indexer } from "@/lib/data";
import { ReorgTable } from "../ui";

export default async function Reorgs() {
  const reorgs = await indexer<any[]>("reorgs?limit=100");
  return (
    <section className="card">
      <h1>Reorgs</h1>
      <p className="note">
        Chain reorganisations the indexer saw while following the node: blocks it had on the canonical chain that the
        node replaced by a branch with more work. The node itself does not report them over the API.
      </p>
      <ReorgTable reorgs={reorgs ?? []} />
    </section>
  );
}
