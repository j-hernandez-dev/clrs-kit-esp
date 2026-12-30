// Vuelve a sacar de Node.js los datos de Unicode que usa el SDK: el orden alfabético español de «Ordenar» y los acentos que
// ignoran las pruebas, para explicar una diferencia, y sus etiquetas.
//
// Uso:
//   node scripts/sdk/update-unicode.mjs [--check]
//
// Sólo hace falta para cambiar a otra versión de Unicode. Con `--check` no escribe nada: dice si
// las tablas guardadas son las mismas. Con otra versión de Node.js pueden no serlo.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { buildAccents, encodeAccents } from "./AccentTable.mjs";
import { buildCollation, encodeCollation } from "./CollationTable.mjs";

const collation = buildCollation();
const accents = buildAccents();
const tables = [
    { name: "Orden alfabético", file: "clrs-vm/src/collation.bin", count: collation.characters.length, bytes: encodeCollation(collation) },
    { name: "Acentos", file: "catalogo/src/accents.bin", count: accents.length, bytes: encodeAccents(accents) }
];

for (const { name, file, count, bytes } of tables) {
    const path = fileURLToPath(new URL(`../../sdk/${file}`, import.meta.url));
    const summary = `${count} caracteres, ${bytes.length} bytes, Unicode ${process.versions.unicode}`;

    if (process.argv.includes("--check")) {
        const isSame = bytes.equals(await readFile(path));

        console.log(`${name}: ${isSame ? "es igual" : "cambia"}. ${summary}.`);
        if (!isSame) { process.exitCode = 1; }
    } else {
        await writeFile(path, bytes);
        console.log(`${name}: guardado. ${summary}.`);
    }
}
