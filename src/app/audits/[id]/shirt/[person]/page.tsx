import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { shirtRun } from "@/core/audit";
import { MARK_STATES, type MarkState } from "@/core/domain";
import { personInfo } from "@/core/people";
import { photoUrl, pictureUrl } from "@/sample/urls";
import { loadAudit } from "@/ui/audit-data";
import { EvidenceRow, pictureLabel, sourceLine } from "@/ui/bits";
import { Drawing } from "@/ui/drawing";
import { EvidencePicture, type View } from "@/ui/evidence-picture";
import { focusOn } from "@/ui/focus";
import { MarkIcon } from "@/ui/icons";

type Props = { params: Promise<{ id: string; person: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Test shirt on ${personInfo((await params).person).name}`, robots: { index: false } };
}

const MEANING: Record<MarkState, { word: string; help: string }> = {
  present: { word: "In place", help: "Right square, right spot, right color." },
  moved: { word: "Moved", help: "We found it somewhere else." },
  changed: { word: "Changed", help: "It is there, but redrawn or recolored." },
  missing: { word: "Gone", help: "Its spot is in plain view and empty." },
  hidden: { word: "Hidden", help: "An arm or the picture edge covers it." },
  unreadable: { word: "Unreadable", help: "In view, but too soft or dark to judge." },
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

  return (
    <div className="wrap pt-8">
      <Link href={`/audits/${audit.id}`} className="no-print inline-flex min-h-11 items-center underline">Back to {audit.name}</Link>
      <h1 className="mt-4 max-w-[20ch] text-[clamp(2rem,4vw,3.2rem)]">{changed ? `The test shirt caught ${changed} ${changed === 1 ? "fib" : "fibs"} on ${person.name}` : `The test shirt came through on ${person.name}`}</h1>
      <div className="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div>
          <EvidencePicture views={views} width={reading.imageWidth} height={reading.imageHeight} focus={focusOn(reading.marks.flatMap((m) => (m.quad ? [m.quad] : [])), reading.imageWidth, reading.imageHeight)} regions={[]} marks={reading.marks.flatMap((m) => (m.quad ? [{ quad: m.quad, number: m.number, state: m.state }] : []))} />
          <p className="mt-3 text-[0.95rem] text-soft">{sourceLine(source)}</p>
        </div>
        <div>
          <div className="grid grid-cols-[9rem_1fr] items-end gap-5">
            <div className="bg-sheet p-2"><Drawing garment={run.garment.id} title="The test shirt as we printed it" /></div>
            <p className="text-soft">This is what we sent. {reading.marks.length} squares, every one numbered, so we know what should be where.</p>
          </div>
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {MARK_STATES.map((s) => {
              const found = reading.marks.filter((m) => m.state === s);
              return (
                <div key={s} className={found.length ? "" : "text-soft"}>
                  <dt className="flex items-center gap-2 font-semibold"><MarkIcon state={s} />{MEANING[s].word}</dt>
                  <dd className="font-display text-3xl font-extrabold tabular-nums">{found.length}</dd>
                  <dd className="text-sm text-soft">{found.length && s !== "present" ? `Number ${found.map((m) => m.number).join(", ")}. ` : ""}{MEANING[s].help}</dd>
                </div>
              );
            })}
          </dl>
          <h2 className="mt-12 text-2xl">Seven checks, one by one</h2>
          <ul className="mt-4">{reading.findings.map((f) => <EvidenceRow key={f.check} finding={f} />)}</ul>
        </div>
      </div>
    </div>
  );
}
