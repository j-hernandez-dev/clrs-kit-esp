// Programas al azar para comparar el SDK con la 3.0.0. La misma semilla da siempre el mismo programa.
import { createFormattedProgram } from "../../test/support/FormattedPrograms.js";
import { createManualProgram } from "../../test/support/ManualPrograms.js";
import { createMethodProgram } from "../../test/support/MethodPrograms.js";
import { createOwnershipProgram } from "../../test/support/OwnershipPrograms.js";
import { createProgram, createRandom, pick, programText } from "../../test/support/RandomPrograms.js";
import { createLibraryProgram } from "./LibraryPrograms.mjs";
import { createMemoryProgram } from "./MemoryPrograms.mjs";
import { createTestingProgram } from "./TestingPrograms.mjs";

/** Los casos independientes que lleva cada programa de memoria. */
const MEMORY_CASES = 4;

const COMPLETE = Object.freeze({
    formato: seed => createFormattedProgram(seed, { hasInnerFunctions: seed % 2 === 0, hasStructures: seed % 3 === 0 }),
    bloques: seed => programText(createProgram(createRandom(seed))),
    biblioteca: seed => createLibraryProgram(createRandom(seed)),
    memoria: seed => createManualProgram(createRandom(seed), MEMORY_CASES),
    propiedad: seed => createOwnershipProgram(createRandom(seed), MEMORY_CASES).source,
    metodos: seed => createMethodProgram(createRandom(seed)).source,
    punteros: seed => createMemoryProgram(createRandom(seed)),
    pruebas: seed => createTestingProgram(createRandom(seed))
});

/**
 * Cada familia y cómo escribe el programa de una semilla. `errores` rompe un programa de las demás
 * en uno o dos lugares: así se comparan también los mensajes.
 *
 * @type {Readonly<Record<string, (seed: number) => string>>}
 */
export const RANDOM_FAMILIES = Object.freeze({
    ...COMPLETE,
    errores(seed) {
        const random = createRandom(seed);
        const source = pick(random, Object.values(COMPLETE))(seed);

        return breakProgram(random() < 0.3 ? breakProgram(source, random) : source, random);
    }
});

/** El nombre del archivo de un programa al azar: el que tiene pruebas también se ejecuta para probarlo. */
export function nameProgram(source) {
    return /^Probar[A-Z0-9]/mu.test(source) ? "programa.prueba.clrs" : "programa.clrs";
}

const PIECES = /\r?\n|[^\S\r\n]+|"[^"\r\n]*"|[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?|./gu;
const INTRUDERS = [
    "si", "sino", "para", "hasta", "bajahasta", "paso", "mientras", "retornar", "escribir", "leer", "incluir", "y", "o", "no",
    "este", "NULO", "VERDAD", "x", "F", "1", "1.", ".5", "1e5", "0x1", "007", "(", ")", "[", "]", "{", "}", ",", ":", ";", "=",
    "==", "!=", "<=", "<-", "+", "-", "*", "/", "%", "^", ".", "&", "@", "$", "\"", "'", "/*", "*/", "//", "\t", "  ", "\n", "\u00a0",
    "ñ", "É", "😀", "¿"
];

/** Quita, repite, cambia o añade una pieza, o corta el programa ahí. */
export function breakProgram(source, random) {
    const pieces = source.match(PIECES) ?? [""];
    const at = Math.floor(random() * pieces.length);
    const change = pick(random, [
        () => pieces.splice(at, 1),
        () => pieces.splice(at, 0, pieces[at]),
        () => pieces.splice(at, 1, pick(random, INTRUDERS)),
        () => pieces.splice(at, 0, pick(random, INTRUDERS)),
        () => pieces.splice(at, 2, ...pieces.slice(at, at + 2).reverse()),
        () => { if (random() < 0.3) { pieces.length = at; } }
    ]);

    change();
    return pieces.join("");
}
