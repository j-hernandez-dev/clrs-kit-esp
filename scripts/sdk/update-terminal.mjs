// Vuelve a sacar lo que escribe el comando de la 3.0.0 con los programas de `sdk/clrs/tests/terminal.txt`, que es lo que tiene
// que escribir `clrs`.
//
// Uso:
//   node scripts/sdk/update-terminal.mjs [--check]
//
// Para añadir un caso se escribe en ese archivo su nombre y sus programas, y este guion pone los resultados. Con `--check` no
// escribe nada: dice si los guardados son los mismos.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COMMAND = fileURLToPath(new URL("../../src/compiler/CliEntry.js", import.meta.url));
const FILE = fileURLToPath(new URL("../../sdk/clrs/tests/terminal.txt", import.meta.url));

const document = readFileSync(FILE, "utf8").replace(/\r\n/gu, "\n");
const [introduction, ...cases] = document.split(/^#### /mu);
const updated = [introduction, ...cases.map(update)].join("#### ");

if (!process.argv.includes("--check")) {
    writeFileSync(FILE, updated);
    console.log(`${cases.length} casos.`);
} else if (updated === document) {
    console.log(`${cases.length} casos iguales.`);
} else {
    console.error("Algún resultado cambió. Vuelve a crearlos con: node scripts/sdk/update-terminal.mjs");
    process.exitCode = 1;
}

function update(text) {
    const [name, ...parts] = text.split(/^## /mu);
    const given = parts.filter(part => /^(?:archivo|entrada)\b/u.test(part));
    const folder = mkdtempSync(path.join(tmpdir(), "clrs-terminal-"));

    try {
        const files = given.filter(part => part.startsWith("archivo ")).map(part => {
            const end = part.indexOf("\n");
            const file = path.join(folder, part.slice("archivo ".length, end));

            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, part.slice(end + 1));
            return path.basename(file);
        });
        const input = given.find(part => part.startsWith("entrada"))?.replace(/^.*\n/u, "") ?? "";
        const { status, stdout, stderr } = spawnSync(process.execPath, [COMMAND, files[0]], { cwd: folder, input, encoding: "utf8" });

        return [name, ...given, `salida ${status}\n${normalized(stdout)}`, `errores\n${normalized(stderr)}`].join("## ");
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

function normalized(text) {
    return text.replace(/Tiempo: \d+ ms/gu, "Tiempo: N ms");
}
