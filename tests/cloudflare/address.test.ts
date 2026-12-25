import { expect, it, vi } from "vitest";
import door from "../../cloudflare/address/_worker.js";

const ask = (method: string, ...answers: (Response | Error)[]) => {
  const fetch = vi.fn(async () => { const next = answers.shift()!; if (next instanceof Error) throw next; return next; });
  return { fetch, answer: door.fetch(new Request("https://liar-liar-attire.pages.dev/shop", { method }), { SITE: { fetch } }) };
};

it("passes a page on, and asks again once when the site did not answer", async () => {
  const fine = ask("GET", new Response("shop"));
  expect(await (await fine.answer).text()).toBe("shop");
  expect(fine.fetch).toHaveBeenCalledTimes(1);

  for (const first of [new Response(null, { status: 522 }), new Error("Network connection lost.")]) {
    const slow = ask("GET", first, new Response("shop"));
    expect(await (await slow.answer).text()).toBe("shop");
    expect(slow.fetch).toHaveBeenCalledTimes(2);
  }
});

it("never sends a change twice, and never hides an answer of the site itself", async () => {
  const change = ask("POST", new Response(null, { status: 522 }));
  expect((await change.answer).status).toBe(522);
  expect(change.fetch).toHaveBeenCalledTimes(1);

  const missing = ask("GET", new Response(null, { status: 503 }));
  expect((await missing.answer).status).toBe(503);
  expect(missing.fetch).toHaveBeenCalledTimes(1);
});
