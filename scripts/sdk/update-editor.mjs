// Vuelve a preguntar al editor de la 3.0.0 lo que está guardado en `sdk/pruebas/editor/preguntas.jsonl`, que es lo que tiene que
// responder `clrs lsp`.
//
// Uso:
//   node scripts/sdk/update-editor.mjs [--check]
//
// Para añadir una pregunta se escribe en ese archivo sin su huella, y este guion la pone. Con `--check` no escribe nada: dice si las
// respuestas siguen siendo las mismas.
import { readFileSync, writeFileSync } from "node:fs";

import { answerEditorCase, EDITOR_CASES, readEditorCases } from "./EditorCases.mjs";

const cases = readEditorCases();
let content = "";

for (const item of cases) { content += `${JSON.stringify(await answerEditorCase(item))}\n`; }

const count = cases.reduce((sum, { questions }) => sum + questions.length, 0);

if (!process.argv.includes("--check")) {
    writeFileSync(EDITOR_CASES, content);
    console.log(`${count} preguntas sobre ${cases.length} programas.`);
} else if (content === readFileSync(EDITOR_CASES, "utf8").replace(/\r\n/gu, "\n")) {
    console.log(`${count} respuestas iguales.`);
} else {
    console.error("Alguna respuesta cambió. Vuelve a crearlas con: node scripts/sdk/update-editor.mjs");
    process.exitCode = 1;
}
