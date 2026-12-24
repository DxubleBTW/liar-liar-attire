/** The full check on a photo of your own: a real person, who has to be an adult and has to agree. */
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { liveAuditId, runLiveCheck } from "@/cli/live-check";
import { AuditSchema, isDone } from "@/core/domain";
import { personInfo } from "@/core/people";
import { createApp } from "@/server/app";
import { ownPhotoFolder } from "@/server/photos";
import { getPersonPhoto } from "@/server/routes/pictures";
import { createFileStore } from "@/server/store/file-store";
import { fakeClock, fakeClothsy, fakeTerminal, readyEnv, tempDir, toolDeps, type FakeClothsy } from "./fakes";

let dataDir: string;
let photo: string;
let fake: FakeClothsy;
let clock: ReturnType<typeof fakeClock>;
const cleanUp: (() => Promise<void>)[] = [];

const picture = (file: string, background: string) =>
  sharp({ create: { width: 600, height: 900, channels: 3, background } }).withExif({ IFD0: { Copyright: "SECRET-PLACE" } }).jpeg().toFile(file);
beforeEach(async () => {
  const data = await tempDir();
  const mine = await tempDir();
  cleanUp.push(data.remove, mine.remove);
  dataDir = data.dir;
  photo = path.join(mine.dir, "Holiday photo.jpg");
  await picture(photo, "#8899aa");
  clock = fakeClock();
  fake = fakeClothsy(clock);
});
afterEach(async () => {
  for (const remove of cleanUp.splice(0)) await remove();
});

const PLAN = ["--products", "harbor-stripe-tee", "--purpose", "demo", "--name", "Me"];
function liveCheck(args: string[], answers: string[] = []) {
  const terminal = fakeTerminal({ answers });
  return { terminal, done: runLiveCheck([...PLAN, ...args], toolDeps({ terminal, clock, env: readyEnv(dataDir), fake })) };
}
const ask = (id: string) => {
  const app = createApp({ store: createFileStore(dataDir), env: {}, ownPhotos: ownPhotoFolder(dataDir) });
  return getPersonPhoto(app)(new Request("http://localhost/"), Promise.resolve({ id }));
};

describe("live check on your own photo", () => {
  it("needs a clear yes from the person in it before anything can be bought", async () => {
    const { terminal, done } = liveCheck(["--photo", `me=${photo}`, "--go"], ["yes"]);
    expect(await done).toBe(1);
    expect(terminal.text).toContain("--photo-consent=yes");
    expect(terminal.text).toContain("an adult who agreed to this try-on");
    expect(terminal.questions).toEqual([]);
    expect(fake.createCalls).toBe(0);
  });

  it("runs the test shirt and the product on it, without asking about AI-made people", async () => {
    const { terminal, done } = liveCheck(["--photo", `me=${photo}`, "--photo-consent=yes", "--go"], ["yes"]);
    expect(await done).toBe(0);
    expect(terminal.questions).toEqual(["Type yes to spend 2 credits: "]);
    expect(terminal.text).not.toContain("Organizer approval");
    const id = liveAuditId({ name: "Me", productIds: ["harbor-stripe-tee"], personIds: ["own-me"], repeats: 1 });
    const audit = AuditSchema.parse(await createFileStore(dataDir).records.read("audits", id));
    expect(audit.runs.every(isDone)).toBe(true);
    expect(personInfo("own-me")).toMatchObject({ kind: "upload", name: 'Photo "me"', label: "Your photo" });
  });

  it("keeps a copy without hidden data where the app can show it, and nowhere else", async () => {
    await liveCheck(["--photo", `me=${photo}`, "--photo-consent=yes"]).done;
    expect(await readdir(ownPhotoFolder(dataDir))).toEqual(["own-me.jpg"]);
    const response = await ask("own-me");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await response.arrayBuffer()).includes("SECRET-PLACE")).toBe(false);
    for (const id of ["own-you", "own-../../.env", "own-"]) expect((await ask(id)).status, id).toBe(404);
  });

  it("does not swap the photo behind an earlier check", async () => {
    await liveCheck(["--photo", `me=${photo}`]).done;
    await picture(photo, "#112233");
    const { terminal, done } = liveCheck(["--photo", `me=${photo}`]);
    expect(await done).toBe(2);
    expect(terminal.text).toContain('There is already another photo called "me". Give this one a new name, such as me2.');
  });

  it("explains a photo it cannot use", async () => {
    await writeFile(photo, "not a picture");
    for (const [args, says] of [[["--photo", `me=${photo}`], "JPEG or PNG"], [["--photo", "me=C:/nowhere/x.jpg"], "could not be read"], [["--photo", photo], "--photo name=path"], [["--photo", `My Face=${photo}`], "--photo name=path"]] as const) {
      const { terminal, done } = liveCheck([...args]);
      expect(await done, says).toBe(2);
      expect(terminal.text).toContain(says);
    }
  });
});
