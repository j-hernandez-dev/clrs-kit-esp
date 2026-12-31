import { complexityReferenceCatalog } from "./complexity-reference-catalog.js";
import { complexityAuditControls } from "./complexity-audit-controls.js";
import {
    DIFFERENTIAL_INPUTS, generateRandomProgram, generateRandomRecursiveProgram
} from "../support/RandomProgramDifferential.js";

// Un subconjunto de desarrollo; las 30 variantes reservadas no entrenan
// las transformaciones ni se suman a este denominador.
const references = [
    "array-sum", "linear-search", "maximum", "reverse-in-place", "horner",
    "insertion-sort", "triangular-loops", "binary-search", "doubling-loop",
    "recursive-array-sum", "longest-common-subsequence"
];

// Precondiciones locales de cuatro controles ya auditados. Las reglas
// sólo se usan en sus fixtures, no son simplificaciones generales de CLRS.
const controls = {
    alias: ["direct-write", "B[n * n - 1] = 0", "A[n * n - 1] = 0"],
    "cortocircuito-y": ["dead-and", "si FALSO y COSTOSA(A) > 0", "si FALSO"],
    "cortocircuito-o": ["dead-or", "si VERDAD o COSTOSA(A) > 0", "si VERDAD"],
    "sum-literal": ["constant-sum", "s = s + Longitud(Copiar([1, 2, 3]))", "s = s + 3"]
};

export function metamorphicCatalog({ seed = 1, count = 0 } = {}) {
    if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isSafeInteger(count) ||
        count < 0 || !Number.isSafeInteger(seed + count)) {
        throw new RangeError("Semilla o cantidad no válida.");
    }
    const entries = references.map(id => {
        const entry = complexityReferenceCatalog.find(item => item.id === id);
        if (!entry) {
            throw new Error("Falta la referencia " + id);
        }
        return { ...entry, group: "reference" };
    });
    for (const { entry } of complexityAuditControls) {
        const [rule, from, to] = controls[entry.id];
        entries.push({
            ...entry, group: "adversarial", rule,
            rewrite(source) {
                const lines = source.split("\n");
                const index = lines.findIndex(line => line.trim() === from);
                if (index < 0) {
                    return null;
                }
                lines[index] = lines[index].replace(from, to);
                return lines.join("\n");
            }
        });
    }

    for (let i = seed; i < seed + count; i += 1) {
        for (const [name, generate, rewriteFunction] of [
            ["loop", generateRandomProgram, "F"],
            ["recursion", generateRandomRecursiveProgram, "R"]
        ]) {
            entries.push({
                ...generate(i), group: "generated", id: name + "-" + i, rewriteFunction,
                domain: { dimensions: ["n"] },
                inputs: Object.fromEntries(DIFFERENTIAL_INPUTS.map(item => [item.name, item.input]))
            });
        }
    }
    return entries;
}
