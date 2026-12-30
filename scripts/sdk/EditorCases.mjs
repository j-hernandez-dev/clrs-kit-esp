import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ReferenceEditor, uriOf } from "./EditorReference.mjs";
import { normalizeAnswer } from "./EditorQuestions.mjs";
import { fingerprint } from "./Fingerprint.mjs";

/** Las preguntas guardadas: un programa por línea, con lo que se pregunta de él y la huella de cada respuesta de la 3.0.0. */
export const EDITOR_CASES = fileURLToPath(new URL("../../sdk/pruebas/editor/preguntas.jsonl", import.meta.url));

/** @returns {{ id: string, files: Record<string, string>, questions: [string, object, string?][] }[]} */
export function readEditorCases() {
    return readFileSync(EDITOR_CASES, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
}

/** Vuelve a preguntar a la 3.0.0. */
export async function answerEditorCase({ id, files, questions }) {
    const editor = new ReferenceEditor(files);
    const textDocument = { uri: uriOf(Object.keys(files)[0]) };
    const answered = [];

    for (const [method, params] of questions) {
        const answer = normalizeAnswer(method, await editor.ask(method, { textDocument, ...params }), textDocument.uri);

        answered.push([method, params, fingerprint(JSON.stringify(answer))]);
    }

    return { id, files, questions: answered };
}
