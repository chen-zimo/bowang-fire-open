import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
for (const directory of ["cmaps", "standard_fonts", "wasm"]) {
  const destination = join(root, "public", "pdfjs", directory);
  // These folders are generated from the installed PDF.js package. Rebuild
  // them so stale files cannot leak into subsequent export/build output.
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  await cp(join(root, "node_modules", "pdfjs-dist", directory), destination, { recursive: true });
}
