/** Works out when every scene, word and caption comes. The recorded voice moves all of it. */
export interface Heard { length: number; words: [word: string, from: number, to: number][] }
export type Spoken = Record<string, Heard>;
/** Quiet before the first word and after the last word of each scene. */
const REST: Record<string, [number, number]> = {
  "01": [0.75, 0.35], "02": [0.35, 0.4], "03": [0.45, 0.6], "04": [0.35, 0.45], "05": [0.3, 0.55],
  "06": [0.35, 0.5], "07": [0.3, 0.45], "08": [0.35, 0.4], "09": [0.3, 4.2],
};
/** The beat of the music. Every new scene starts on one. */
export const BEAT = 60 / 112;
export const onBeat = (t: number) => Math.ceil(t / BEAT - 1e-6) * BEAT;
export interface Part { id: string; start: number; end: number; voice: number; talk: number }
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ']/g, "").replace(/\s+/g, " ").trim();

export class Times {
  parts: Part[] = [];
  length = 0;
  constructor(private spoken: Spoken) {
    for (const [id, [before, after]] of Object.entries(REST)) {
      const talk = spoken[id]!.length, start = this.length, voice = start + before;
      this.length = onBeat(voice + talk + after);
      this.parts.push({ id, start, end: this.length, voice, talk });
    }
  }
  part(n: number) { return this.parts[n - 1]!; }
  /** The second at which `phrase` of scene `n` is said. `again` takes the second, third time that it comes up. */
  at(n: number, phrase: string, side: "start" | "end" = "start", again = 0): number {
    const p = this.part(n), words = this.spoken[p.id]!.words, want = plain(phrase).split(" ");
    let left = again;
    for (let i = 0; i + want.length <= words.length; i++) {
      if (want.every((w, k) => plain(words[i + k]![0]) === w) && left-- === 0) return p.voice + (side === "start" ? words[i]![1] : words[i + want.length - 1]![2]);
    }
    throw new Error(`Scene ${n} does not say "${phrase}".`);
  }
  captions() {
    const rows: { text: string; from: number; to: number }[] = [];
    for (const p of this.parts) {
      const words = numbers(this.spoken[p.id]!.words), own: typeof rows = [];
      const close = (row: typeof words) => own.push({ text: say(row.map((w) => w[0]).join(" ")), from: p.voice + row[0]![1], to: p.voice + row.at(-1)![2] });
      // Whole sentences if they fit, or else cut near the middle, best after a comma or before a small word.
      const cut = (row: typeof words) => {
        const text = say(row.map((w) => w[0]).join(" "));
        if (text.length <= 54) return void close(row);
        let best = 1, cost = 1e9;
        for (let i = 1; i < row.length; i++) { const n = row.slice(0, i).map((w) => w[0]).join(" ").length, last = row[i - 1]![0], next = row[i]![0], c = Math.abs(n - text.length / 2) - (/[,:]$/.test(last) ? 20 : 0) - (/^(and|or|with|that|while|to|by|in|on|from|before)$/i.test(next) ? 12 : 0) + (/^(the|a|an|its|own|of|to|in|on|and|or)$/i.test(last) ? 20 : 0); if (c < cost) { cost = c; best = i; } }
        cut(row.slice(0, best)); cut(row.slice(best));
      };
      let row: typeof words = [];
      words.forEach((w, i) => { row.push(w); const next = words[i + 1]; if (!next || (/[.!?]$/.test(w[0]) && (row.length > 2 || next[1] - w[2] > 0.45))) { cut(row); row = []; } });
      own.forEach((r, i) => { r.to = own[i + 1] ? Math.min(own[i + 1]!.from, r.to + 1.2) : r.to + 0.5; });
      rows.push(...own);
    }
    return rows;
  }
}
/** Words that make one number stay together in a caption. */
const NUMBERS = ["one hundred ninety eight", "one hundred eighty eight", "twenty eight", "other ten"];
function numbers(w: Heard["words"]): Heard["words"] {
  const out: Heard["words"] = [];
  for (let i = 0; i < w.length; i++) { const n = NUMBERS.map((x) => x.split(" ")).find((x) => x.every((q, k) => w[i + k] && plain(w[i + k]![0]) === q)); if (!n) { out.push(w[i]!); continue; } const last = w[i + n.length - 1]!; out.push([say(w.slice(i, i + n.length).map((q) => q[0]).join(" ")), w[i]![1], last[2]]); i += n.length - 1; }
  return out;
}
/** Numbers are spoken as words, but they read better as numbers. */
const say = (s: string) => s.replace(/one hundred ninety eight/i, "198").replace(/one hundred eighty eight/i, "188").replace(/other ten/i, "other 10").replace(/twenty eight/i, "28").replace(/\beleven\b/i, "11");
