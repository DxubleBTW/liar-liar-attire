/**
 * Builds the public site for Cloudflare into .open-next. Run it through npm run build:cloudflare.
 * OpenNext copies every value from .env files into the files it uploads, so this refuses to run beside one.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { cp, readFile } from "node:fs/promises";
import path from "node:path";
import { CACHE_DIR as READY_PAGES } from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";
import { APP_FILES } from "../cloudflare/app-files";

const secretFiles = readdirSync(".").filter((name) => (name.startsWith(".env") && name !== ".env.example") || name.startsWith(".dev.vars"));
if (secretFiles.length > 0) {
  console.error(`Stopped before building. ${secretFiles.join(" and ")} would be copied into the files that go online.\nBuild from a clean copy instead. docs/deploy-cloudflare.md has the commands.`);
  process.exit(1);
}

const cli = path.join("node_modules", "@opennextjs", "cloudflare", "dist", "cli", "index.js");
const built = spawnSync(process.execPath, [cli, "build"], { stdio: "inherit", env: { ...process.env, CLOUDFLARE_BUILD: "yes" } });
if (built.status !== 0) process.exit(built.status ?? 1);

const values = await readFile(path.join(".open-next", "cloudflare", "next-env.mjs"), "utf8");
if (values.replace(/export const \w+ = \{\};\s*/g, "") !== "") {
  console.error("Stopped. The build holds values from an environment file, so it must not go online.");
  process.exit(1);
}

if (!existsSync(path.join(".open-next", "assets"))) throw new Error("The build made no static files.");
// The pages made by the build. OpenNext puts them here in its own deploy command, which this project does not use.
await cp(path.join(".open-next", "cache"), path.join(".open-next", "assets", READY_PAGES), { recursive: true });

const files = path.join(".open-next", "assets", APP_FILES);
for (const folder of ["people", "plates", "garments", "replay"]) await cp(path.join("assets", folder), path.join(files, folder), { recursive: true });
console.log("Ready in .open-next. No environment values inside.");
