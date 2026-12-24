import type { Metadata } from "next";
import { PRODUCTS } from "@/catalog/products";
import { Drawing } from "@/ui/drawing";
import { TryLive } from "@/ui/try-live";

export const metadata: Metadata = { title: "Try one photo", description: "One live try-on through Clothsy, with our check on top." };

export default function TryPage() {
  return (
    <div className="wrap pt-12">
      <h1 className="text-[clamp(2.2rem,5vw,4rem)]">Try one photo</h1>
      <p className="mt-4 max-w-[62ch] text-lg">One real try-on through Clothsy, checked by us the moment it arrives.</p>
      <TryLive products={PRODUCTS.map((p) => ({ id: p.id, name: p.name, drawing: <Drawing garment={p.id} /> }))} />
    </div>
  );
}
