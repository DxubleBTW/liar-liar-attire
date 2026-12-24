/**
 * For a shop's CI: fails when a preview got worse than its baseline or needs a hand check.
 * Usage: npm run check:audit -- --audit <id> [--fail-on worse|check] [--json]
 * Exit codes: 0 passed, 1 failed, 2 wrong input.
 */
import { runCheck } from "@/cli/check";
import { nodeTerminal } from "@/cli/terminal";

process.exitCode = await runCheck(process.argv.slice(2), { terminal: nodeTerminal(), env: process.env, cwd: process.cwd() });
