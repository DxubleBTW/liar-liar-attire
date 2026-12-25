/** Gets a file and tries again when the connection drops, so one hiccup does not end a long render. */
export async function get(url: string, tries = 5): Promise<Response> {
  for (let n = 1; ; n++) {
    try { const r = await fetch(url); if (r.ok) return r; throw new Error(`${url} answered ${r.status}`); }
    catch (e) { if (n === tries) throw e; await new Promise((go) => setTimeout(go, 150 * n)); }
  }
}
