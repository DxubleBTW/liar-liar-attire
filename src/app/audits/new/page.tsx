import type { Metadata } from "next";
import { PRODUCTS } from "@/catalog/products";
import { DRAWN_PEOPLE } from "@/core/people";
import { loadAudit } from "@/ui/audit-data";
import { Drawing } from "@/ui/drawing";
import { NewCheck } from "@/ui/new-check";

export const metadata: Metadata = { title: "Run your own check" };

export default async function NewCheckPage({ searchParams }: { searchParams: Promise<{ after?: string | string[] }> }) {
  const { after } = await searchParams;
  const old = typeof after === "string" ? await loadAudit(after) : null;
  return (
    <div className="wrap pt-12">
      <h1 className="text-[clamp(2.2rem,5vw,4rem)]">{old ? "Check again" : "Run your own check"}</h1>
      <p className="mt-4 max-w-[62ch] text-lg">Choose products and people. We dress everyone in the test shirt first, then in your products, and judge every preview.</p>
      <NewCheck
        products={PRODUCTS.map((p) => ({ id: p.id, name: p.name, drawing: <Drawing garment={p.id} /> }))}
        people={DRAWN_PEOPLE.map((p) => p.id)}
        baseline={old ? { id: old.id, name: old.name, productIds: old.productIds, personIds: old.personIds.filter((id) => DRAWN_PEOPLE.some((p) => p.id === id)) } : null}
      />
    </div>
  );
}
