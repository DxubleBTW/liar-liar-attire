/** Entry point for `npm run live:on` and `npm run live:off`. Everything it does is in src/cli/live-on.ts. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runLiveOff, runLiveOn, type Upload } from "@/cli/live-on";
import { nodeTerminal } from "@/cli/terminal";
import { ADDRESS } from "../cloudflare/site-address";

const budget = Number(/"LIVE_CREDIT_BUDGET":\s*"(\d+)"/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1] ?? 0);
const upload: Upload = (secrets) => {
  const wrangler = path.join("node_modules", "wrangler", "bin", "wrangler.js");
  // Through standard input, so the key is never part of a command that other programs can list.
  return spawnSync(process.execPath, [wrangler, "secret", "bulk"], { input: JSON.stringify(secrets), stdio: ["pipe", "inherit", "inherit"] }).status === 0;
};

const terminal = nodeTerminal();
process.exitCode = process.argv[2] === "off" ? runLiveOff({ terminal, address: ADDRESS, upload }) : await runLiveOn({ terminal, env: process.env, address: ADDRESS, budget, upload });
