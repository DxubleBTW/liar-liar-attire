/** The path a first-time visitor takes: home, the sample check, one held-back preview, the downloads. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { CELL_LINK, field, only, textField } from "./support";

const SAMPLE = "/audits/sample-update";
const CSV_HEADER = ["Product", "Person", "Try", "Try status", "Our verdict", "Final verdict", "Override note", "Check", "Outcome", "Severity", "Finding", "Measured", "Expected", "Unit", "Confidence", "Source", "Captured at", "Try-on time (ms)"];

const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");

/** The parts of the JSON export these tests rely on. */
function readExport(text: string): { cells: number; rows: number } {
  const data: unknown = JSON.parse(text);
  const audit = field(data, "audit");
  const products = field(audit, "productIds");
  const people = field(audit, "personIds");
  const rows = field(data, "rows");
  if (!isTextList(products) || !isTextList(people) || !Array.isArray(rows)) throw new Error("The JSON export has no audit.productIds, audit.personIds or rows");
  return { cells: products.length * people.length, rows: rows.length };
}

/** RFC 4180: quoted fields may hold commas, doubled quotes and line breaks. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text.charAt(i + 1) === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

async function download(page: Page, linkName: string): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: linkName, exact: true }).click()]);
  return readFile(await file.path(), "utf8");
}

test("the main button opens the complete sample check in one click", async ({ page }) => {
  only("desktop", "phone");
  await page.goto("/");
  await page.getByRole("link", { name: "Open the sample check", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${SAMPLE}$`));

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Simulated", { exact: true }).first()).toBeVisible();

  // Complete means nothing is still running and every product on every person has a verdict.
  const { cells } = readExport(await (await page.request.get(`/api/audits/sample-update/export?format=json`)).text());
  await expect(page.getByText(/Dressing and checking/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /not checked yet/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: CELL_LINK })).toHaveCount(cells);
});

test("a held-back cell shows its reason, its next step and both pictures", async ({ page }) => {
  only("desktop", "phone");
  await page.goto(SAMPLE);
  await page.getByRole("link", { name: /: By hand/ }).first().click();
  await expect(page).toHaveURL(/\/audits\/sample-update\/[^/]+\/[^/]+$/);

  // The gate hands shops the checker's own reason for a held-back preview, so it is the reason this page must show.
  const [, product, person] = /\/audits\/sample-update\/([^/]+)\/([^/]+)$/.exec(new URL(page.url()).pathname) ?? [];
  const gate: unknown = await (await page.request.get(`/api/gate?audit=sample-update&product=${product}&person=${person}`)).json();
  expect(textField(gate, "show")).toBe("photo");
  expect(textField(gate, "decidedBy")).toBe("checker");
  await expect(page.getByText(textField(gate, "reason"), { exact: true }).first()).toBeVisible();

  await expect(page.getByText("Check by hand", { exact: true }).first()).toBeVisible();
  const nextStep = page.locator('dt:text-is("What to do") + dd');
  await expect(nextStep).toBeVisible();
  await expect(nextStep).toHaveText(/\S/);

  // The try-on, labelled as generated. The sample says "Simulated try-on", the label the gate contract gives pretend engines.
  const tryOn = page.getByRole("img", { name: /^(AI-generated|Simulated) try-on of the .+ on .+/ });
  await expect(tryOn).toBeVisible();
  await expect(tryOn).toHaveAccessibleName(/\S/);

  await page.getByRole("button", { name: "Original photo" }).click();
  const original = page.getByRole("img", { name: /^The original picture of .+, before the try-on$/ });
  await expect(original).toBeVisible();
  await expect(original).toHaveAccessibleName(/\S/);
});

test("the JSON and CSV exports download and parse", async ({ page }) => {
  only("desktop", "phone");
  await page.goto(SAMPLE);

  const json = readExport(await download(page, "Download JSON"));
  expect(json.rows).toBeGreaterThan(0);

  const [header, ...rows] = parseCsv(await download(page, "Download CSV"));
  expect(header).toEqual(CSV_HEADER);
  // The CSV has one row per finding, so it matches the JSON rows, and between them the rows cover every cell.
  expect(rows).toHaveLength(json.rows);
  expect(rows.every((r) => r.length === CSV_HEADER.length), "every CSV row has every column").toBe(true);
  expect(new Set(rows.map(([productName, personName]) => `${productName} | ${personName}`)).size).toBe(json.cells);
});
