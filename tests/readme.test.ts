import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { matrix, verdictCounts } from "@/core/audit";
import { builtIn } from "@/sample";

const readme = readFileSync(path.join(__dirname, "..", "README.md"), "utf8");

it("the tour in the README names the numbers the sample check really shows", () => {
  const { safe, warn, check } = verdictCounts(matrix(builtIn("sample-update")!));
  expect(readme).toContain(`It holds ${safe + warn + check} previews, ${safe} safe, ${warn} with a warning and ${check} held back`);
});
