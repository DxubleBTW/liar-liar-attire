/** Who the photo set is. Only photos added with live-check --photo show real people, and those stay on one computer. */

/** "sample" photos are for simulated checks, "sent" photos went to Clothsy, and "upload" photos are a visitor's own. */
export type PersonKind = "sample" | "sent" | "upload";
export interface PersonInfo {
  id: string;
  /** Neutral on purpose. We never describe or label bodies. */
  name: string;
  kind: PersonKind;
  /** Printed on the original photo. */
  label: string;
}

export const LABEL: Record<PersonKind, string> = {
  sample: "Test photo",
  sent: "Test photo",
  upload: "Your photo",
};

const person = (id: string, name: string, kind: PersonKind): PersonInfo => ({ id, name, kind, label: LABEL[kind] });
const five = (prefix: string, kind: PersonKind): readonly PersonInfo[] => [..."ABCDE"].map((letter, i) => person(`${prefix}${i + 1}`, `Person ${letter}`, kind));

/** The same five photos twice: cut off at the neck for our own simulator, and whole for a real try-on engine. */
export const SAMPLE_PEOPLE = five("m", "sample");
export const SENT_PEOPLE = five("p", "sent");

const known = new Map([...SAMPLE_PEOPLE, ...SENT_PEOPLE].map((p) => [p.id, p]));
/** A photo added with live-check --photo. The rest of the id is the name it was given. */
export const OWN_PHOTO = /^own-[a-z0-9]{1,20}$/;
export const personInfo = (id: string): PersonInfo => known.get(id) ?? person(id, OWN_PHOTO.test(id) ? `Photo "${id.slice(4)}"` : "Your photo", "upload");
export const personName = (id: string): string => personInfo(id).name;
