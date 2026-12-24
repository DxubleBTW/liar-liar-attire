import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProduct, PRODUCTS } from "@/catalog/products";
import { SAMPLE_UPDATE } from "@/sample";
import { Drawing } from "@/ui/drawing";
import { ShopTryOn } from "@/ui/shop-try-on";

type Props = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => PRODUCTS.map((p) => ({ id: p.id }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: PRODUCTS.some((p) => p.id === id) ? getProduct(id).name : "Product not found" };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  if (!PRODUCTS.some((p) => p.id === id)) notFound();
  const { name, price, blurb } = getProduct(id);
  return (
    <div className="wrap pt-8">
      <Link href="/shop" className="inline-flex min-h-11 items-center underline">All products</Link>
      <div className="mt-4">
        <ShopTryOn audit={SAMPLE_UPDATE.id} product={id} name={name} price={price} blurb={blurb} people={SAMPLE_UPDATE.personIds} drawing={<Drawing garment={id} title={`${name}, product photo`} />} />
      </div>
    </div>
  );
}
