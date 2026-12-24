import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProduct } from "@/catalog/products";
import { sameKind } from "@/core/audit";
import { loadAudit, mayEdit, slim } from "@/ui/audit-data";
import { AuditView } from "@/ui/audit-view";
import { Drawing } from "@/ui/drawing";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const audit = await loadAudit((await params).id);
  return { title: audit?.name ?? "Check not found", robots: { index: false } };
}

export default async function AuditPage({ params }: Props) {
  const audit = await loadAudit((await params).id);
  if (!audit) notFound();
  const earlier = audit.baselineId ? await loadAudit(audit.baselineId) : null;
  const baseline = earlier && sameKind(earlier, audit) ? earlier : null;
  return (
    <AuditView
      canEdit={await mayEdit(audit.id)}
      audit={slim(audit)} baseline={baseline ? slim(baseline) : null}
      products={audit.productIds.map((id) => ({ id, name: getProduct(id).name, drawing: <Drawing garment={id} /> }))}
    />
  );
}
