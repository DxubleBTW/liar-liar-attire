/**
 * Copies a finished live audit into assets/replay so it can be played back without a key.
 * Usage: npm run save-replay -- <auditId>
 */
import { replayFolder, runSaveReplay } from "@/cli/save-replay";
import { nodeTerminal } from "@/cli/terminal";

process.exitCode = await runSaveReplay(process.argv.slice(2), { terminal: nodeTerminal(), env: process.env, cwd: process.cwd(), folder: replayFolder(process.cwd()) });
