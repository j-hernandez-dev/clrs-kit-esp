// Vuelve a sacar de Node.js el orden alfabético español que usa «Ordenar» en CLRS VM.
//
// Uso:
//   node scripts/sdk/update-collation.mjs [--check]
//
// Sólo hace falta para cambiar a otra versión de Unicode. Con `--check` no escribe nada: dice si
// la tabla guardada es la misma. Con otra versión de Node.js puede no serlo.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { buildCollation, encodeCollation } from "./CollationTable.mjs";

const FILE = fileURLToPath(new URL("../../sdk/clrs-vm/src/collation.bin", import.meta.url));

const collation = buildCollation();
const bytes = encodeCollation(collation);
const summary = `${collation.characters.length} caracteres, ${bytes.length} bytes, Unicode ${process.versions.unicode}`;

if (process.argv.includes("--check")) {
    const isSame = bytes.equals(await readFile(FILE));

    console.log(`${isSame ? "La tabla es la misma" : "La tabla cambia"}: ${summary}.`);
    process.exitCode = isSame ? 0 : 1;
} else {
    await writeFile(FILE, bytes);
    console.log(`Tabla guardada: ${summary}.`);
}
