import { readFile, writeFile } from "node:fs/promises";
import { Packer } from "docx";
import { buildPlanAnalysisDocument } from "../app/lib/plan-word-export.js";

const state = JSON.parse(
  await readFile(new URL("./fixtures/plan-export-state.json", import.meta.url), "utf8"),
);
const document = buildPlanAnalysisDocument(state, {
  rangeStart: "2024-04-01",
  rangeEnd: "2024-04-08",
  exportedAt: "2024-04-13T02:00:00.000Z",
});
await writeFile(process.argv[2], await Packer.toBuffer(document));
