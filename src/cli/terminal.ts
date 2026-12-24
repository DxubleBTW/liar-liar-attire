/**
 * The terminal and the clock, passed in so the command-line tools can be tested without either.
 */
import { createInterface } from "node:readline/promises";

export interface Terminal {
  /** One line for the person at the terminal. */
  out(line: string): void;
  /** One line about a problem. */
  err(line: string): void;
  /** True only when a person can type an answer. */
  readonly interactive: boolean;
  /** Shows the question and returns what was typed. */
  ask(question: string): Promise<string>;
}

export interface Clock {
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export function nodeTerminal(): Terminal {
  return {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    // Both ends must be a terminal: a piped "yes" must never be able to spend credits.
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    async ask(question) {
      const reader = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await reader.question(question);
      } finally {
        reader.close();
      }
    },
  };
}

const HIDDEN = "[hidden]";

/** Replaces every secret in a piece of text. Secrets shorter than 4 characters are not worth hiding and would mangle text. */
export function redact(text: string, secrets: readonly string[]): string {
  return secrets.filter((s) => s.length >= 4).reduce((t, secret) => t.replaceAll(secret, HIDDEN), text);
}

/** Every line and question goes through redact(), so a secret inside an error message never reaches the screen. */
export function redacting(terminal: Terminal, secrets: readonly string[]): Terminal {
  return {
    out: (line) => terminal.out(redact(line, secrets)),
    err: (line) => terminal.err(redact(line, secrets)),
    interactive: terminal.interactive,
    ask: (question) => terminal.ask(redact(question, secrets)),
  };
}

/** Plain text for an unexpected error. Only the message: stack traces mean nothing to a shop owner. */
export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
