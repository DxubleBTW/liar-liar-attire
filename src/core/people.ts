/** Who the photo set is. Nobody here is a real person. */
import { MANNEQUINS } from "@/sim/people";

export type PersonKind = "mannequin" | "fictional" | "upload";
export interface PersonInfo {
  id: string;
  /** Neutral on purpose. We never describe or label bodies. */
  name: string;
  kind: PersonKind;
  /** Shown beside the picture, always. */
  label: string;
}

export const LABEL: Record<PersonKind, string> = {
  mannequin: "Drawn mannequin",
  fictional: "Fictional AI-generated person",
  upload: "Your photo",
};

const person = (id: string, name: string, kind: PersonKind): PersonInfo => ({ id, name, kind, label: LABEL[kind] });

export const DRAWN_PEOPLE: readonly PersonInfo[] = MANNEQUINS.map((m) => person(m.id, m.label, "mannequin"));
export const FICTIONAL_PEOPLE: readonly PersonInfo[] = ["p1", "p2", "p3", "p4", "p5"].map((id, i) => person(id, `Person ${"ABCDE"[i]}`, "fictional"));

const known = new Map([...DRAWN_PEOPLE, ...FICTIONAL_PEOPLE].map((p) => [p.id, p]));
export const personInfo = (id: string): PersonInfo => known.get(id) ?? person(id, "Your photo", "upload");
export const personName = (id: string): string => personInfo(id).name;
