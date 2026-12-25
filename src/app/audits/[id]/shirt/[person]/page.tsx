import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { shirtRun } from "@/core/audit";
import { createDesign, PALETTE, type DesignId } from "@/core/shirt/design";
import { MARK_STATES, type MarkState } from "@/core/domain";
import { personInfo } from "@/core/people";
import { photoUrl, pictureUrl } from "@/sample/urls";
import { loadAudit } from "@/ui/audit-data";
import { byUrgency, EvidenceRow, listOf, pictureLabel, sourceLine } from "@/ui/bits";
import { EvidencePicture, type View } from "@/ui/evidence-picture";
import { focusOn } from "@/ui/focus";
import { Flat } from "@/ui/garment";
import { MarkIcon } from "@/ui/icons";
import { morphName } from "@/ui/morph";
import { Spotlight } from "@/ui/spotlight";
import { Tile } from "@/ui/tile";
import { Title } from "@/ui/title";

type Props = { params: Promise<{ id: string; person: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Test shirt on ${personInfo((await params).person).name}`, robots: { index: false } };
}

const MEANING: Record<MarkState, { word: string; help: string }> = {
  present: { word: "In place", help: "Right spot, right color." },
  moved: { word: "Moved", help: "Found somewhere else." },
  changed: { word: "Changed", help: "Redrawn or recolored." },
  missing: { word: "Gone", help: "The spot is in plain view, and empty." },
  hidden: { word: "Hidden", help: "Covered by an arm or the picture edge." },
  unreadable: { word: "Unreadable", help: "Too soft or dark to judge." },
};

export default async function ShirtEvidence({ params }: Props) {
  const { id, person: personId } = await params;
  const audit = await loadAudit(id);
  const run = audit?.personIds.includes(personId) ? shirtRun(audit, personId) : null;
  if (!audit || !run) notFound();
  const person = personInfo(personId);
  const { reading, image, source } = run.state;
  const baseline = audit.baselineId ? await loadAudit(audit.baselineId) : null;
  const old = baseline ? shirtRun(baseline, personId) : null;
  const label = pictureLabel(audit.mode);
  const views: View[] = [
    { id: "now", label: "Try-on", src: pictureUrl(audit.id, image), alt: `${label} of the numbered test shirt on ${person.name}`, stamp: label },
    { id: "photo", label: "Original photo", src: photoUrl(person.id), alt: `The original picture of ${person.name}, before the try-on`, stamp: person.label },
    ...(old && baseline ? [{ id: "old", label: "Last check", src: pictureUrl(baseline.id, old.state.image), alt: `${label} from the last check`, stamp: "Last check" }] : []),
  ];
  const changed = reading.findings.filter((f) => f.outcome === "changed").length;
  const inks = new Map(createDesign(run.garment.id as DesignId, audit.shirt.seed, audit.shirt.version).marks.map((m) => [m.id, PALETTE[m.color]]));

  return (
    <div className="wrap pt-3">
      <Link href={`/audits/${audit.id}`} className="no-print inline-flex min-h-11 items-center underline">Back to {audit.name}</Link>
      <Title long className="mt-3 max-w-[20ch]">{changed ? `The test shirt caught ${changed} ${changed === 1 ? "fib" : "fibs"} on ${person.name}` : `The test shirt came through on ${person.name}`}</Title>
      <Spotlight className="mt-8 grid gap-x-14 gap-y-10 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-5 lg:self-start">
          <EvidencePicture name={morphName(audit.id, "shirt", person.id)} views={views} width={reading.imageWidth} height={reading.imageHeight} focus={focusOn(reading.marks.flatMap((m) => (m.quad ? [m.quad] : [])), reading.imageWidth, reading.imageHeight)} regions={[]} marks={reading.marks.flatMap((m) => (m.quad ? [{ quad: m.quad, number: m.number, state: m.state, light: m.id }] : []))} />
          <p className="mt-3 text-base text-soft">{sourceLine(source)}</p>
        </div>
        <div>
          <div className="grid grid-cols-[9rem_1fr] items-center gap-5">
            <Flat garment={`test-shirt-${run.garment.id}${audit.shirt.version === "1" ? "-v1" : ""}`} alt="The test shirt as we printed it" sizes="144px" />
            <p className="text-soft">This is what we sent. {reading.marks.length} numbered squares, so we know what should be where.</p>
          </div>
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 sm:grid-cols-3">
            {MARK_STATES.map((s) => {
              const found = reading.marks.filter((m) => m.state === s);
              return (
                <div key={s} className={found.length ? "" : "text-soft"}>
                  <dt className="flex items-center gap-2.5 font-semibold"><MarkIcon state={s} />{MEANING[s].word}</dt>
                  <dd className="number mt-2">{found.length}</dd>
                  {found.length && s !== "present" ? (
                    <dd className="mt-2"><span className="sr-only">Squares {listOf(found.map((m) => String(m.number)))}</span><span aria-hidden="true" className="flex flex-wrap gap-1.5">{found.map((m) => <span key={m.id} data-lights={m.id}><Tile ink={inks.get(m.id)}>{m.number}</Tile></span>)}</span></dd>
                  ) : null}
                  <dd className="mt-1.5 text-base text-soft">{MEANING[s].help}</dd>
                </div>
              );
            })}
          </dl>
          <h2 className="small-heading mt-14">The checks, one by one</h2>
          <ul className="mt-4">{byUrgency(reading.findings).map((f) => <EvidenceRow key={f.check} finding={f} />)}</ul>
        </div>
      </Spotlight>
    </div>
  );
}
