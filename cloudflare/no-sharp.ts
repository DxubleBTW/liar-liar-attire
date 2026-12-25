/** Stands in for sharp in the Cloudflare build, where a native library cannot run. Reaching it is a bug, so it says so. */
export default function sharp(): never {
  throw new Error("This copy of the app has no sharp.");
}
