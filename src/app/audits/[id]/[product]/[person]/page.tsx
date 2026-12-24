import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProduct } from "@/catalog/products";
import { cell, leadRun, sameKind, shirtRun } from "@/core/audit";
import { isDone, type Audit } from "@/core/domain";
import { personInfo } from "@/core/people";
import { photoUrl, pictureUrl } from "@/sample/urls";
import { mayEdit, loadAudit } from "@/ui/audit-data";
import { CHECK_NAME, EvidenceRow, pictureLabel, sourceLine } from "@/ui/bits";
import { DecisionPanel } from "@/ui/decision-panel";
import { Drawing } from "@/ui/drawing";
import { EvidencePicture, type View } from "@/ui/evidence-picture";
import { focusOn } from "@/ui/focus";

type Props = { params: Promise<{ id: string; product: string; person: string }>; searchParams: Promise<{ try?: string | string[] }> };
const load = async ({ params }: Pick<Props, "params">) => {
  const { id, product, person } = await params;
  const audit = await loadAudit(id);
  return audit && audit.productIds.includes(product) && audit.personIds.includes(person) ? { audit, product: getProduct(product), person: personInfo(person) } : null;
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const found = await load(props);
  return { title: found ? `${found.product.name} on ${found.person.name}` : "Preview not found", robots: { index: false } };
}

const neighbors = (audit: Audit, productId: string, personId: string): { before: string; after: string } => {
  const all = audit.productIds.flatMap((p) => audit.personIds.map((m) => `/audits/${audit.id}/${p}/${m}`));
  const at = all.indexOf(`/audits/${audit.id}/${productId}/${personId}`);
  return { before: all.at(at - 1)!, after: all[(at + 1) % all.length]! };
};

export default async function EvidencePage(props: Props) {
  const found = await load(props);
  if (!found) notFound();
  const { audit, product, person } = found;
  const c = cell(audit, product.id, person.id);
  // The try behind the verdict comes first. Every other try is one click away.
  const wanted = Number((await props.searchParams).try);
  const lead = leadRun(audit, c);
  const run = c.runs.filter(isDone).find((r) => r.repeat === wanted) ?? lead;
  const failed = c.runs.find((r) => r.state.status === "failed");
  const shirt = shirtRun(audit, person.id);
  const earlier = audit.baselineId ? await loadAudit(audit.baselineId) : null;
  const baseline = earlier && sameKind(earlier, audit) ? earlier : null;
  const old = baseline && baseline.productIds.includes(product.id) ? leadRun(baseline, cell(baseline, product.id, person.id)) : null;
  const { before, after } = neighbors(audit, product.id, person.id);
  const label = pictureLabel(audit.mode);

  const views: View[] = run ? [
    { id: "now", label: "Try-on", src: pictureUrl(audit.id, run.state.image), alt: `${label} of the ${product.name} on ${person.name}`, stamp: label },
    { id: "photo", label: "Original photo", src: photoUrl(person.id), alt: `The original picture of ${person.name}, before the try-on`, stamp: person.label },
    ...(old && baseline ? [{ id: "old", label: "Last check", src: pictureUrl(baseline.id, old.state.image), alt: `${label} from the last check, ${baseline.name}`, stamp: "Last check" }] : []),
  ] : [];

  return (
    <div className="wrap pt-8">
      <nav aria-label="Previews" className="no-print flex flex-wrap items-center justify-between gap-x-3">
        <Link href={`/audits/${audit.id}`} className="block min-h-11 max-w-full content-center truncate underline">Back to {audit.name}</Link>
        <span className="flex gap-5 max-sm:w-full"><Link href={before} className="min-h-11 content-center underline">Previous</Link><Link href={after} className="min-h-11 content-center underline">Next</Link></span>
      </nav>
      <h1 className="mt-4 text-[clamp(2rem,4vw,3.2rem)]">{product.name} on {person.name}</h1>

      {run && c.decision ? (
        <div className="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div>
            {c.runs.length > 1 ? (
              <nav aria-label="Tries of this pair" className="no-print mb-4">
                <p className="text-[0.95rem] text-soft">We ran this pair {c.runs.length} times. The verdict counts every try.</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {c.runs.map((r) => (
                    <li key={r.id}>
                      {isDone(r) ? (
                        <Link href={`?try=${r.repeat}`} scroll={false} aria-current={r === run ? "true" : undefined} className={`inline-flex min-h-11 items-center border-2 px-3.5 font-semibold no-underline ${r === run ? "border-ink bg-ink text-sheet" : "border-line bg-sheet hover:border-ink"}`}>Try {r.repeat}{r === lead ? ", behind the verdict" : ""}</Link>
                      ) : <span className="inline-flex min-h-11 items-center border-2 border-line px-3.5 text-soft">Try {r.repeat} failed{r.state.status === "failed" ? `: ${r.state.failure.message}` : ""}</span>}
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
            <EvidencePicture
              views={views} width={run.state.reading.imageWidth} height={run.state.reading.imageHeight} marks={[]}
              focus={shirt ? focusOn(shirt.state.reading.marks.flatMap((m) => (m.quad ? [m.quad] : [])), run.state.reading.imageWidth, run.state.reading.imageHeight) : null}
              regions={run.state.reading.findings.filter((f) => f.outcome === "changed").flatMap((f) => f.regions.map((quad) => ({ quad, name: CHECK_NAME[f.check] })))}
            />
            <p className="mt-3 text-[0.95rem] text-soft">{sourceLine(run.state.source)}</p>
          </div>
          <div>
            <DecisionPanel auditId={audit.id} productId={product.id} personId={person.id} decision={c.decision} saved={c.override} setAside={c.setAside} canEdit={await mayEdit(audit.id)} />

            <section className="mt-12" aria-labelledby="own">
              <div className="grid grid-cols-[6.5rem_1fr] items-end gap-5">
                <div className="bg-sheet p-2"><Drawing garment={product.id} title={`${product.name}, the real product`} /></div>
                <div><h2 id="own" className="text-2xl">What we see on the product</h2><p className="mt-1 text-soft">Compared with this drawing of the real garment.</p></div>
              </div>
              <ul className="mt-5">{run.state.reading.findings.map((f) => <EvidenceRow key={f.check} finding={f} />)}</ul>
              <p className="border-t border-line pt-4 text-[0.95rem] text-soft">Not part of this check: sleeves, the shape of the neckline, how the fabric feels, and whether it fits. A try-on picture cannot prove fit.</p>
            </section>

            <section className="mt-12 border-t-2 border-ink pt-6" aria-labelledby="ruler">
              <h2 id="ruler" className="text-2xl">What the test shirt says about {person.name}</h2>
              <p className="mt-1 text-soft">This is separate evidence. It tells how the engine treats clothes on this person. It is not proof about this product.</p>
              {shirt ? (
                <>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {shirt.state.reading.findings.map((f) => <li key={f.check} className={`px-2.5 py-1 font-semibold ${f.outcome === "ok" ? "bg-calm-wash text-calm" : f.outcome === "changed" ? "bg-scorch-wash text-scorch-ink" : "bg-line text-ink"}`}>{CHECK_NAME[f.check]}: {f.outcome === "ok" ? "true" : f.outcome === "changed" ? "changed" : "not readable"}</li>)}
                  </ul>
                  <Link href={`/audits/${audit.id}/shirt/${person.id}`} className="mt-3 inline-flex min-h-11 items-center underline">Look at the test shirt on {person.name}</Link>
                </>
              ) : <p className="mt-3">There is no test-shirt picture for this person yet.</p>}
            </section>
          </div>
        </div>
      ) : (
        <div className="mt-8 max-w-xl border-l-4 border-tape pl-5">
          <p className="text-xl font-semibold">{failed?.state.status === "failed" ? "This try-on did not work" : "This preview is not ready yet"}</p>
          <p className="mt-1">{failed?.state.status === "failed" ? `${failed.state.failure.message} Your shop shows the normal product photo until it does.` : "Keep the check open and it will finish. Until then your shop shows the normal product photo."}</p>
          <Link href={`/audits/${audit.id}`} className="btn mt-5">Back to the check</Link>
        </div>
      )}
    </div>
  );
}
