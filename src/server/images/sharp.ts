/** sharp is a native library, so it is loaded when a picture needs it and not when the app starts. Hosts without it never ask. */
type Sharp = (typeof import("sharp"))["default"];

let loaded: Promise<Sharp> | undefined;
export const loadSharp = (): Promise<Sharp> => (loaded ??= import("sharp").then((module) => module.default));
