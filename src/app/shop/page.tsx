import type { Metadata } from "next";
import Link from "next/link";
import { PRODUCTS } from "@/catalog/products";
import { Drawing } from "@/ui/drawing";

export const metadata: Metadata = { title: "Sample shop", description: "A made-up clothing shop with the try-on gate built in." };

export default function ShopPage() {
  return (
    <div className="wrap pt-12">
      <h1 className="text-[clamp(2.4rem,6vw,5rem)]">Halfmoon Supply</h1>
      <p className="mt-4 max-w-[60ch] text-lg">A made-up shop with our gate built in. Open a product, pick a person, and watch what the gate lets through. Every product here also has a normal photo to fall back on.</p>
      <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-3 lg:gap-x-8">
        {PRODUCTS.map((p) => (
          <li key={p.id}>
            <Link href={`/shop/${p.id}`} className="group block no-underline">
              <div className="aspect-[4/5] bg-sheet p-[12%]"><Drawing garment={p.id} className="transition-transform duration-200 group-hover:scale-[1.03]" /></div>
              <p className="mt-3 flex flex-wrap justify-between gap-x-4 text-lg font-semibold"><span className="group-hover:underline">{p.name}</span><span className="tabular-nums">{p.price}</span></p>
            </Link>
          </li>
        ))}
      </ul>
      <section className="mt-24 grid gap-8 border-t-2 border-ink pt-8 lg:grid-cols-[1fr_1.3fr]" aria-labelledby="plug">
        <div>
          <h2 id="plug" className="text-3xl">Put the gate in your own shop</h2>
          <p className="mt-3 max-w-[46ch]">One component, or one request if your shop is not built with React. If we are slow, broken or unsure, your normal photo stays up.</p>
        </div>
        <pre tabIndex={0} aria-label="Code sample" className="overflow-x-auto bg-ink p-5 text-[0.92rem] leading-relaxed text-sheet"><code>{`<TryOnGate audit="your-check" product="harbor-stripe-tee"
           person="m2" describe="Harbor Stripe Tee on a model">
  <img src="/harbor-stripe-tee.jpg" alt="Harbor Stripe Tee" />
</TryOnGate>

GET /api/gate?audit=your-check&product=harbor-stripe-tee&person=m2
{ "show": "preview" | "caption" | "photo", "caption": …, "image": … }`}</code></pre>
      </section>
    </div>
  );
}
