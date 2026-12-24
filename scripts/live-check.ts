/**
 * A full audit with real Clothsy try-ons, saved where the web app can open it.
 * Usage: npm run live-check -- --products a,b --people p1,p2 --repeats 1 --purpose demo --name "..." [--organizers-approved=yes] [--go]
 */
import { runLiveCheck } from "@/cli/live-check";
import { realWiring } from "@/cli/live-session";
import { nodeTerminal, systemClock } from "@/cli/terminal";

process.exitCode = await runLiveCheck(process.argv.slice(2), { terminal: nodeTerminal(), clock: systemClock, env: process.env, cwd: process.cwd(), wiring: realWiring(process.env) });
