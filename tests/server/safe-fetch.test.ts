import { createServer as createHttpServer, type RequestListener } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPublicAddress } from "@/server/net/addresses";
import { FetchProblem, fetchImage, type FetchImageOptions, type Resolver } from "@/server/net/safe-fetch";
import type { Platform } from "@/server/platform";

const PRIVATE = [
  "0.0.0.0", "0.255.255.255", "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.127.255.255",
  "127.0.0.1", "127.255.255.254", "169.254.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
  "192.0.0.1", "192.0.0.255", "192.0.2.1", "192.88.99.1", "192.168.0.1", "192.168.255.255",
  "198.18.0.1", "198.19.255.255", "198.51.100.7", "203.0.113.9", "224.0.0.1", "239.255.255.255",
  "240.0.0.1", "255.255.255.255",
  "::", "::1", "fc00::1", "fdff:ffff::1", "fe80::1", "FE80::1", "febf:ffff::1", "ff00::", "ff02::1",
  "2001:db8::1", "2001:db8:ffff:ffff::1", "64:ff9b::1", "64:ff9b::808:808", "64:ff9b::8.8.8.8", "64:ff9b:1::1", "fec0::1", "2001:0:1::1", "2002:a00:1::1", "100::1",
  "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::FFFF:7F00:1", "::ffff:169.254.169.254",
  "::ffff:a9fe:a9fe", "0:0:0:0:0:ffff:192.168.1.1", "::127.0.0.1", "::10.0.0.1", "::a00:1", "::0.0.0.2",
];
const PUBLIC = [
  "1.1.1.1", "8.8.8.8", "9.255.255.255", "11.0.0.1", "93.184.216.34", "100.63.255.255", "100.128.0.0",
  "126.255.255.255", "128.0.0.1", "169.253.255.255", "169.255.0.1", "172.15.255.255", "172.32.0.0",
  "192.0.1.1", "192.0.3.1", "192.88.98.1", "192.88.100.1", "192.167.255.255", "192.169.0.1",
  "198.17.255.255", "198.20.0.0", "198.51.101.1", "203.0.114.1", "223.255.255.255",
  "2606:4700:4700::1111", "2001:4860:4860::8888", "2001:db9::1", "2001:db7:ffff::1", "fbff::1", "fe7f::1",
  "64:ff9a::1", "::ffff:8.8.8.8", "::ffff:808:808", "::8.8.8.8",
];
const UNPARSABLE = [
  "", "localhost", "example.com", "1.2.3", "01.2.3.4", "256.1.1.1", "0x7f.0.0.1", "2130706433", " 8.8.8.8",
  "8.8.8.8 ", "[::1]", "[2606:4700:4700::1111]", "fe80::1%eth0", "2606:4700::1111%1", "::ffff:999.1.1.1",
  "1:2:3:4:5:6:7:8:9", "2606:4700:::1", "gggg::1",
];

describe("isPublicAddress", () => {
  it.each(PRIVATE)("refuses %s", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(PUBLIC)("accepts %s", (ip) => expect(isPublicAddress(ip)).toBe(true));
  it.each(UNPARSABLE)("refuses unparsable %j", (ip) => expect(isPublicAddress(ip)).toBe(false));
});

// ------------------------------------------------------------------ local servers
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function closeServer(server: Server, sockets: Set<Socket>): () => Promise<void> {
  return () =>
    new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
}

async function listen(server: Server): Promise<number> {
  const sockets = new Set<Socket>();
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(closeServer(server, sockets));
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

async function http(handler: RequestListener): Promise<{ base: string; hits: () => number }> {
  let count = 0;
  const server = createHttpServer((req, res) => {
    count++;
    handler(req, res);
  });
  const port = await listen(server);
  return { base: `http://127.0.0.1:${port}`, hits: () => count };
}

/** A raw TCP server, for responses node:http would refuse to send. */
async function tcp(onSocket: (socket: Socket) => void): Promise<string> {
  const server = createTcpServer((socket) => {
    socket.on("error", () => undefined);
    socket.once("data", () => onSocket(socket));
  });
  return `http://127.0.0.1:${await listen(server)}`;
}

const LOCAL: FetchImageOptions = { allowHosts: ["127.0.0.1"], allowInsecureForTests: true };
const REMOTE: FetchImageOptions = { allowHosts: ["images.example.com"] };
const never: Resolver = () => new Promise(() => undefined);
const answer = (...addresses: string[]): Resolver & { calls: string[] } => {
  const calls: string[] = [];
  return Object.assign((host: string) => {
    calls.push(host);
    return Promise.resolve(addresses);
  }, { calls });
};

async function problem(work: Promise<unknown>): Promise<FetchProblem> {
  try {
    await work;
  } catch (error) {
    if (error instanceof FetchProblem) return error;
    throw error;
  }
  throw new Error("expected a FetchProblem");
}

/** Cloudflare has no DNS or sockets of its own, so there the same rules run on top of fetch. */
describe.each(["sockets", "fetch"] as const)("fetchImage over a local server, with %s", (way) => {
  beforeEach(() => {
    if (way === "fetch") globalThis.liarLiarPlatform = {} as Platform;
  });
  afterEach(() => {
    globalThis.liarLiarPlatform = undefined;
  });

  it("returns the body bytes", async () => {
    const body = Buffer.alloc(5000, 7);
    const { base } = await http((_req, res) => res.end(body));
    expect(Buffer.from(await fetchImage(`${base}/r.png`, LOCAL))).toEqual(body);
  });

  it("refuses a redirect instead of following it", async () => {
    const { base, hits } = await http((_req, res) => {
      res.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" });
      res.end();
    });
    const p = await problem(fetchImage(`${base}/r.png`, LOCAL));
    expect([p.code, p.status, hits()]).toEqual(["redirect", 302, 1]);
  });

  it.each([404, 410, 500])("reports HTTP %i with its status", async (status) => {
    const { base } = await http((_req, res) => {
      res.statusCode = status;
      res.end("nope");
    });
    const p = await problem(fetchImage(`${base}/r.png`, LOCAL));
    expect([p.code, p.status]).toEqual(["http-status", status]);
  });

  it("refuses a declared Content-Length above maxBytes", async () => {
    const { base } = await http((_req, res) => res.end(Buffer.alloc(2048)));
    expect((await problem(fetchImage(`${base}/r.png`, { ...LOCAL, maxBytes: 1024 }))).code).toBe("too-large");
  });

  it("stops a chunked body with no Content-Length once maxBytes is passed", async () => {
    let sent = 0;
    let stopped = false;
    const { base } = await http((_req, res) => {
      res.on("close", () => (stopped = true));
      const pump = (): void => {
        if (stopped || sent >= 64 * 1024 * 1024) {
          res.end();
          return;
        }
        sent += 64 * 1024;
        res.write(Buffer.alloc(64 * 1024), () => setImmediate(pump));
      };
      pump();
    });
    expect((await problem(fetchImage(`${base}/r.png`, { ...LOCAL, maxBytes: 256 * 1024 }))).code).toBe("too-large");
    expect(sent).toBeLessThan(64 * 1024 * 1024);
  });

  it("stops a close-delimited body with no length header once maxBytes is passed", async () => {
    const base = await tcp((socket) => {
      socket.write("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nConnection: close\r\n\r\n");
      socket.write(Buffer.alloc(2 * 1024 * 1024, 1));
    });
    expect((await problem(fetchImage(`${base}/r.png`, { ...LOCAL, maxBytes: 64 * 1024 }))).code).toBe("too-large");
  });

  it("never returns more than a lying Content-Length allows", async () => {
    const base = await tcp((socket) => {
      socket.write("HTTP/1.1 200 OK\r\nContent-Length: 16\r\nConnection: close\r\n\r\n");
      socket.write(Buffer.alloc(1024 * 1024, 2));
    });
    const bytes = await fetchImage(`${base}/r.png`, { ...LOCAL, maxBytes: 64 * 1024 });
    expect(bytes.length).toBe(16);
  });

  it("treats a body shorter than its Content-Length as a network error", async () => {
    const base = await tcp((socket) => {
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nonly-a-little");
    });
    expect((await problem(fetchImage(`${base}/r.png`, LOCAL))).code).toBe("network");
  });

  it("hits the deadline on a slow body", async () => {
    const { base } = await http((_req, res) => {
      res.writeHead(200, { "content-length": "100000" });
      res.write(Buffer.alloc(10));
    });
    const started = performance.now();
    expect((await problem(fetchImage(`${base}/r.png`, { ...LOCAL, timeoutMs: 300 }))).code).toBe("timeout");
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("hits the deadline when no response comes", async () => {
    const { base } = await http(() => undefined);
    expect((await problem(fetchImage(`${base}/r.png`, { ...LOCAL, timeoutMs: 200 }))).code).toBe("timeout");
  });

  it("reports a refused connection as a network error", async () => {
    const server = createTcpServer();
    const port = await listen(server);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect((await problem(fetchImage(`http://127.0.0.1:${port}/r.png`, LOCAL))).code).toBe("network");
  });

  it("keeps the query string out of every error message", async () => {
    const { base } = await http((req, res) => {
      if (req.url?.startsWith("/redirect")) res.writeHead(302, { location: "/x" });
      else if (req.url?.startsWith("/gone")) res.statusCode = 404;
      else return;
      res.end();
    });
    const query = "?token=TOPSECRET&sig=TOPSECRET";
    const failures = await Promise.all([
      problem(fetchImage(`${base}/redirect${query}`, LOCAL)),
      problem(fetchImage(`${base}/gone${query}`, LOCAL)),
      problem(fetchImage(`${base}/hang${query}`, { ...LOCAL, timeoutMs: 200 })),
      problem(fetchImage(`https://evil.test/r.png${query}`, REMOTE)),
      problem(fetchImage(`https://10.0.0.1/r.png${query}`, { allowHosts: ["10.0.0.1"] })),
      problem(fetchImage(`http://images.example.com/r.png${query}`, REMOTE)),
    ]);
    expect(failures.map((p) => p.code)).toEqual(["redirect", "http-status", "timeout", "host-not-allowed", "private-address", "bad-url"]);
    for (const p of failures) expect(`${p.message} ${p.stack ?? ""}`).not.toContain("TOPSECRET");
  });
});

describe("fetchImage on a host that only has fetch", () => {
  it("never opens a socket of its own", async () => {
    const { base } = await http((_req, res) => res.end("ok"));
    const used: string[] = [];
    const real = globalThis.fetch;
    globalThis.liarLiarPlatform = {} as Platform;
    globalThis.fetch = (input, init) => {
      used.push(`${String(input)} ${init?.redirect}`);
      return real(input, init);
    };
    try {
      await fetchImage(`${base}/r.png?a=1`, LOCAL, never);
    } finally {
      globalThis.fetch = real;
      globalThis.liarLiarPlatform = undefined;
    }
    expect(used).toEqual([`${base}/r.png?a=1 manual`]);
  });
});

describe("fetchImage URL and DNS rules", () => {
  it.each([
    "not a url", "http://images.example.com/r.png", "ftp://images.example.com/r.png", "file:///etc/passwd",
    "https://images.example.com:8443/r.png", "https://user:pw@images.example.com/r.png", "https://user@images.example.com/r.png",
    "https://:pw@images.example.com/r.png",
  ])("refuses %s as a bad URL", async (url) => {
    expect((await problem(fetchImage(url, REMOTE, never))).code).toBe("bad-url");
  });

  it.each([
    "https://images.example.com.evil.test/r.png", "https://evil-images.example.com/r.png", "https://images.example.com./r.png",
    "https://sub.images.example.com/r.png", "https://example.com/r.png", "https://images%2eexample.com.evil.test/r.png",
  ])("refuses host of %s", async (url) => {
    expect((await problem(fetchImage(url, REMOTE, never))).code).toBe("host-not-allowed");
  });

  it("matches an allowed host case-insensitively and with an explicit :443", async () => {
    const resolve = answer("10.1.2.3");
    expect((await problem(fetchImage("https://IMAGES.Example.COM:443/r.png", REMOTE, resolve))).code).toBe("private-address");
    expect(resolve.calls).toEqual(["images.example.com"]);
  });

  it.each([
    ["10.0.0.1", "93.184.216.34"],
    ["93.184.216.34", "10.0.0.1"],
    ["2606:4700:4700::1111", "::ffff:127.0.0.1"],
    ["169.254.169.254"],
  ])("refuses a DNS answer containing a non-public address %j", async (...addresses) => {
    const resolve = answer(...addresses);
    expect((await problem(fetchImage("https://images.example.com/r.png", REMOTE, resolve))).code).toBe("private-address");
    expect(resolve.calls).toHaveLength(1);
  });

  it("refuses a DNS answer that is empty or not an address", async () => {
    expect((await problem(fetchImage("https://images.example.com/r.png", REMOTE, answer()))).code).toBe("network");
    expect((await problem(fetchImage("https://images.example.com/r.png", REMOTE, answer("not-an-ip")))).code).toBe("private-address");
  });

  it("reports a failing resolver as a network error", async () => {
    const failing: Resolver = () => Promise.reject(new Error("getaddrinfo ENOTFOUND images.example.com"));
    expect((await problem(fetchImage("https://images.example.com/r.png", REMOTE, failing))).code).toBe("network");
  });

  it("checks IP-literal hosts without DNS", async () => {
    const resolve = answer("93.184.216.34");
    const p = await problem(fetchImage("https://10.0.0.1/r.png", { allowHosts: ["10.0.0.1"] }, resolve));
    expect(p.code).toBe("private-address");
    expect(resolve.calls).toHaveLength(0);
  });

  it("covers DNS with the same deadline", async () => {
    const started = performance.now();
    const p = await problem(fetchImage("https://images.example.com/r.png", { ...REMOTE, timeoutMs: 200 }, never));
    expect(p.code).toBe("timeout");
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it("allows only http://127.0.0.1:<port> in test mode, and still checks allowHosts", async () => {
    const { base } = await http((_req, res) => res.end("ok"));
    const port = new URL(base).port;
    const cases: [string, readonly string[], string][] = [
      [`http://localhost:${port}/r.png`, ["localhost"], "bad-url"],
      [`http://127.0.0.2:${port}/r.png`, ["127.0.0.2"], "bad-url"],
      [`http://[::1]:${port}/r.png`, ["[::1]"], "bad-url"],
      [`http://127.0.0.1:${port}/r.png`, ["images.example.com"], "host-not-allowed"],
    ];
    for (const [url, allowHosts, code] of cases) {
      expect((await problem(fetchImage(url, { allowHosts, allowInsecureForTests: true }, never))).code).toBe(code);
    }
    expect((await problem(fetchImage(`${base}/r.png`, { allowHosts: ["127.0.0.1"] }))).code).toBe("bad-url");
  });
});
