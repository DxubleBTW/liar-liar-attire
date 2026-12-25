/** The words of the first page, scene by scene. Each title arrives with a fib in it and corrects itself. */

interface Said { id: string; says: string; link?: { href: string; name: string } }
/** `big` is the one thing to remember, set large, and `unit` finishes it. */
export interface Tab extends Said { name: string; big: string; unit: string }
export interface Question extends Said { ask: string }
export interface Chapter {
  id: string;
  /** Short name for the row of small squares. */
  name: string;
  title: string;
  fib: string;
  lead: string;
  /** Said in its place when the scene is a still picture, where nothing can be tapped or turned. */
  stillLead?: string;
  tabs?: readonly Tab[];
  questions?: readonly Question[];
}

export const CHAPTERS = [
  {
    id: "loose", name: "Start", title: "Catch AI try-on fibs", fib: "Catch AI try-on ribs",
    lead: "Shops use AI to show their clothes on a person. Sometimes the AI changes the clothes. We catch it before your customers do.",
  },
  {
    id: "shirt", name: "Test shirt", title: "28 squares, one shirt", fib: "28 squares, one skirt",
    lead: "We made a shirt we know by heart. Any try-on tool can wear it.",
    tabs: [
      { id: "place", name: "Place", big: "28", unit: "places", says: "Every square has one spot on the shirt. If it moves, we see it." },
      { id: "number", name: "Number", big: "1–28", unit: "and no other", says: "They run from 1 to 28. Any other number is made up." },
      { id: "ink", name: "Color", big: "6", unit: "inks", says: "There are six inks, and we know which square wears which." },
    ],
  },
  {
    id: "repaint", name: "Repaint", title: "AI paints a\u00a0new one", fib: "AI prints a\u00a0new one",
    lead: "A try-on doesn’t move your shirt onto a person. It paints a new shirt from scratch.",
    tabs: [
      { id: "dots", name: "Dots", big: "0%", unit: "painted", says: "Many picture AIs start with random dots." },
      { id: "half", name: "Halfway", big: "50%", unit: "painted", says: "They turn the dots into something that looks right." },
      { id: "done", name: "Done", big: "100%", unit: "painted", says: "Looking right is not being right. Read the numbers." },
    ],
  },
  {
    id: "wrong", name: "Find them", title: "Three came back wrong", fib: "Three came back worng",
    lead: "This is a simulated try-on of our shirt. Tap the three squares that changed.",
    stillLead: "This is a simulated try-on of our shirt. Three squares changed. Can you see which?",
  },
  {
    id: "clothes", name: "Real clothes", title: "Same shirt? Not quite", fib: "Same shirt? Not quiet",
    lead: "Normal clothes have no numbers, so we compare the two pictures. Drag the shirt to turn it.",
    stillLead: "Normal clothes have no numbers, so we compare the two pictures.",
    tabs: [
      { id: "neckband", name: "Neckband", big: "Navy", unit: "should be grey", says: "The try-on dyed the neckband. Nobody asked it to.", link: { href: "/audits/clothsy-real", name: "This one really happened" } },
      { id: "emblem", name: "Emblem", big: "18%", unit: "too wide", says: "The half-moon on the chest came back stretched." },
      { id: "stripes", name: "Stripes", big: "10", unit: "should be 11", says: "Count the navy stripes. The shop’s shirt has 11. The try-on has 10, spread out to fill the space, so square 11 has none." },
    ],
  },
  {
    id: "verdicts", name: "Verdicts", title: "Show, warn or check", fib: "Show, worn or check",
    lead: "Each square is one preview from our sample shop, with a verdict and a reason.",
  },
  {
    id: "blind", name: "Blind test", title: "We tried to fool it", fib: "We tried to cool it",
    lead: "We hid fibs in simulated pictures the checker had never seen.",
  },
  {
    id: "asks", name: "FAQ", title: "FAQ", fib: "FAX",
    lead: "What a shop asks us first.",
  },
  {
    id: "yours", name: "Your turn", title: "Now check your shop", fib: "Now check your ship",
    lead: "Pick the clothes, the people and a pretend AI. Then see what gets past it. No account and no key.",
  },
] as const satisfies readonly Chapter[];
export type ChapterId = (typeof CHAPTERS)[number]["id"];
