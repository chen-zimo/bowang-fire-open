import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Packer } from "docx";

import { buildPlanAnalysisDocument } from "../app/lib/plan-word-export.js";

const fixture = JSON.parse(
  await readFile(new URL("../tests/fixtures/plan-export-state.json", import.meta.url), "utf8"),
);
const outputPath = resolve(process.argv[2] || "output/bowang-fire-word-demo.docx");
const document = buildPlanAnalysisDocument(fixture, {
  rangeStart: "2024-04-01",
  rangeEnd: "2024-04-08",
  exportedAt: "2024-04-09T01:30:00.000Z",
});
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, await Packer.toBuffer(document));
process.stdout.write(`${outputPath}\n`);
