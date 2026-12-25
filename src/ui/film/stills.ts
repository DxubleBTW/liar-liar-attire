/** Pictures of the first page's scenes, for computers that cannot draw them. `npm run build:stills` takes them. */
export const STILLS = "/home/stills";
export const SHAPES = { wide: { width: 1440, height: 900 }, tall: { width: 390, height: 844 } } as const;
/** The stage uses its tall layout below this shape too. */
export const TALL = "(max-aspect-ratio: 21/20)";

/** `turned` is the second picture of a scene: the AI's side of a shirt, or the three squares once they are found. */
export const stillName = (scene: string, tab: number, turned: boolean): string => `${scene}-${tab}${turned ? "-turned" : ""}`;
