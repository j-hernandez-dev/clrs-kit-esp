// Vuelve a calcular con la 3.0.0 los resultados de los programas guardados en sdk/pruebas/casos.
//
// Uso:
//   node scripts/sdk/update-references.mjs [--check]
//
// Hace falta al añadir un resultado que antes no se guardaba. Con `--check` no escribe nada: sólo
// dice qué casos cambiarían. No debería cambiar ninguno, porque la 3.0.0 está congelada.
import { computeReferences, readCases, saveCases, writeCase } from "./ReferenceCases.mjs";

const cases = await readCases();
const references = await computeReferences(cases.map(({ program }) => program));
const updated = cases.map(({ group, program }, index) => ({ group, line: writeCase(group, program, references[index]) }));
const changed = updated.filter(({ line }, index) => line !== cases[index].line);

for (const { line } of changed) { console.log(`Cambia ${JSON.parse(line).id}`); }

if (process.argv.includes("--check")) {
    console.log(`${cases.length} casos; cambian ${changed.length}.`);
    process.exitCode = changed.length === 0 ? 0 : 1;
} else {
    await saveCases(updated);
    console.log(`${cases.length} casos guardados; cambiaron ${changed.length}.`);
}
