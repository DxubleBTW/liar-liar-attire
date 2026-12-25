import type { Metadata } from "next";
import { PRODUCTS } from "@/catalog/products";
import { Title } from "@/ui/title";
import { TryLive, type SavedTry } from "@/ui/try-live";
import { pictureUrl } from "@/sample/urls";
import { leadRun, matrix } from "@/core/audit";
import { builtIn } from "@/sample";
import { getProduct } from "@/catalog/products";
import { personInfo } from "@/core/people";

export const metadata: Metadata = { title: "Try one photo", description: "One live try-on through Clothsy, with our check on top." };

/** Real try-ons from the shipped check, for when live ones are off. */
function savedTries(): SavedTry[] {
  const real = builtIn("clothsy-real");
  return real ? matrix(real).flatMap((c) => {
    const run = leadRun(real, c);
    return run && c.final ? [{ href: `/audits/${real.id}/${c.productId}/${c.personId}`, image: pictureUrl(real.id, run.state.image), name: `${getProduct(c.productId).name} on ${personInfo(c.personId).name}`, verdict: c.final }] : [];
  }) : [];
}

export default function TryPage() {
  return (
    <div className="wrap pt-6 lg:pt-10">
      <Title fib="Dry one photo">Try one photo</Title>
      <p className="mt-4 max-w-[62ch] text-lg">One real try-on through Clothsy, checked by us the moment it arrives.</p>
      <TryLive products={PRODUCTS.map((p) => ({ id: p.id, name: p.name }))} saved={savedTries()} />
    </div>
  );
}
