/**
 * Drawn mannequins. They are clearly not people, which keeps simulated pictures from passing as real ones.
 * Sizes are in pixels of a 768 x 1152 picture. They describe drawings, never a visitor.
 */
export interface Mannequin {
  id: string;
  label: string;
  tone: string;
  under: string;
  trousers: string;
  backdrop: readonly [string, string];
  shoulder: number;
  chest: number;
  waist: number;
  hip: number;
  arm: number;
  /** Degrees each arm hangs away from the body. */
  armAngle: readonly [number, number];
  /** Sideways drift of the hips against the shoulders, in pixels. */
  sway: number;
  /** Top of the shoulders and end of the torso. */
  shoulderY: number;
  crotchY: number;
  headRadius: number;
}

export const PICTURE = { width: 768, height: 1152 } as const;

export const MANNEQUINS: readonly Mannequin[] = [
  { id: "m1", label: "Mannequin 1", tone: "#8a5a3c", under: "#8f959e", trousers: "#2f3a4f", backdrop: ["#b7c5ca", "#a0b0b7"], shoulder: 116, chest: 97, waist: 84, hip: 95, arm: 27, armAngle: [17, 16], sway: 0, shoulderY: 232, crotchY: 622, headRadius: 58 },
  { id: "m2", label: "Mannequin 2", tone: "#e3bd9d", under: "#7d8a86", trousers: "#5a5046", backdrop: ["#bfb6d3", "#a99fc1"], shoulder: 126, chest: 119, waist: 122, hip: 128, arm: 34, armAngle: [21, 20], sway: 3, shoulderY: 236, crotchY: 628, headRadius: 59 },
  { id: "m3", label: "Mannequin 3", tone: "#5a3a2a", under: "#a19a8d", trousers: "#6b6f76", backdrop: ["#bccab1", "#a5b59a"], shoulder: 104, chest: 89, waist: 74, hip: 98, arm: 23, armAngle: [18, 22], sway: -5, shoulderY: 240, crotchY: 624, headRadius: 56 },
  { id: "m4", label: "Mannequin 4", tone: "#c48e63", under: "#858b99", trousers: "#3d4a3f", backdrop: ["#b3bfd3", "#9caac1"], shoulder: 132, chest: 113, waist: 96, hip: 103, arm: 33, armAngle: [19, 17], sway: 2, shoulderY: 222, crotchY: 618, headRadius: 58 },
  { id: "m5", label: "Mannequin 5", tone: "#f0d3bd", under: "#93a0a8", trousers: "#41394d", backdrop: ["#cbbda3", "#b6a78b"], shoulder: 109, chest: 105, waist: 103, hip: 120, arm: 30, armAngle: [22, 19], sway: 4, shoulderY: 246, crotchY: 632, headRadius: 57 },
];

export function getMannequin(id: string): Mannequin {
  const found = MANNEQUINS.find((m) => m.id === id);
  if (!found) throw new Error(`Unknown mannequin: ${id}`);
  return found;
}
