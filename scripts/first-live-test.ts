/**
 * The first paid Clothsy test: 3 shirt designs on 2 fictional people, 6 credits.
 * Usage: npm run first-live-test -- [--organizers-approved=yes] [--go]
 */
import { runFirstLiveTest } from "@/cli/first-live-test";
import { realWiring } from "@/cli/live-session";
import { nodeTerminal, systemClock } from "@/cli/terminal";

process.exitCode = await runFirstLiveTest(process.argv.slice(2), { terminal: nodeTerminal(), clock: systemClock, env: process.env, cwd: process.cwd(), wiring: realWiring(process.env) });
