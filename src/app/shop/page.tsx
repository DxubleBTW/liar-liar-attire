import type { Metadata } from "next";
import { PRODUCTS } from "@/catalog/products";
import { SAMPLE_UPDATE } from "@/sample";
import { ShopFloor } from "@/ui/shop-floor";
import { Title } from "@/ui/title";

export const metadata: Metadata = { title: "Sample shop", description: "A made-up clothing shop with the try-on gate built in." };

export default function ShopPage() {
  return (
    <>
      <ShopFloor audit={SAMPLE_UPDATE.id} items={PRODUCTS.map(({ id, name, price }) => ({ id, name, price }))} people={SAMPLE_UPDATE.personIds}>
        <Title fib="Halfnoon Supply">Halfmoon Supply</Title>
        <p className="mt-4 max-w-[46ch] text-lg">A made-up shop with our gate built in. A try-on that passed shows up. A fib we caught never does.</p>
      </ShopFloor>
      <section className="wrap mt-28 lg:mt-36" aria-labelledby="plug">
        <div className="grid items-center gap-x-14 gap-y-8 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <div>
            <h2 id="plug" className="heading">Put the gate in your own shop</h2>
            <p className="mt-4 max-w-[44ch] text-lg">One React component, or one web request for any other shop. If we are slow, broken or unsure, your normal photo stays up.</p>
          </div>
          <pre tabIndex={0} aria-label="Code sample" className="code"><code>{`<TryOnGate audit="your-check" product="harbor-stripe-tee"
           person="m2" describe="Harbor Stripe Tee on a model">
  <img src="/harbor-stripe-tee.jpg" alt="Harbor Stripe Tee" />
</TryOnGate>

GET /api/gate?audit=your-check&product=harbor-stripe-tee&person=m2
{ "show": "preview" | "caption" | "photo", "caption": …, "image": … }`}</code></pre>
        </div>
      </section>
    </>
  );
}
