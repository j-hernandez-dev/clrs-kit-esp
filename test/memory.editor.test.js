import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CLRSCorrectionPlanner } from "../src/language/corrections/index.js";
import { SourceText } from "../src/language/CommentLines.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemoryDiagnosticsService } from "../src/language/diagnostics/MemoryDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { createManualProgram } from "./support/ManualPrograms.js";
import { MAIN, main, MEM, run } from "./support/MemoryPrograms.js";
import { createOwnershipProgram } from "./support/OwnershipPrograms.js";
import { createRandom } from "./support/RandomPrograms.js";

/** Lo que el editor sabe de la memoria: avisos, correcciones, sugerencias y cambio de nombre. */

const HEADER = `${MEM}incluir "clrs.lib.std"
Nodo
    clave: Entero32
    siguiente: Puntero
Punto
    x: Entero8
    total: Entero32
Nodo.Ver()
    escribir este.clave
Punto.Mover(dx)
    este.x = este.x + dx
Crear(n)
    r = ReservarConPropiedad(Nodo)
    r.clave = n
    r.siguiente = NULO
    retornar r
Manual(n)
    r = Reservar(Nodo)
    r.clave = n
    r.siguiente = NULO
    retornar r
Buscar(lista, clave)
    mientras lista != NULO
        si lista.clave == clave
            retornar lista
        lista = Prestar(lista.siguiente)
    retornar NULO
`;
const FIRST_LINE = HEADER.split("\n").length;
const lineOf = line => `la línea ${FIRST_LINE + line}`;

function snapshotOf(sourceCode, { files = {} } = {}) {
    const { frontend, ...analysis } = new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) })
        .analyze(sourceCode, { sourcePath: MAIN });

    return { ...analysis, ast: frontend?.ast, sourceCode, sourcePath: MAIN };
}

const warningsOf = (sourceCode, options) => new MemoryDiagnosticsService().diagnose(snapshotOf(sourceCode, options));

/** Cada aviso, con la línea de `Principal` donde está. */
function describeWarnings(lines) {
    const snapshot = snapshotOf(`${HEADER}${main(...lines)}`);

    assert.deepEqual(snapshot.diagnostics.map(({ message }) => message), [], lines.join("\n"));

    return new MemoryDiagnosticsService().diagnose(snapshot).map(({ message, location }) => [message, location.startLine - FIRST_LINE]);
}

function expectWarnings(cases) {
    for (const [lines, ...expected] of cases) { assert.deepEqual(describeWarnings(lines), expected, lines.join("\n")); }
}

function applyPlan(sourceCode, { edits }) {
    const text = new SourceText(sourceCode);
    const positioned = edits.map(({ location, startOffset, endOffset, newText }) => location == null ? { startOffset, endOffset, newText } : {
        startOffset: text.offsetAt({ line: location.startLine, column: location.startColumn }),
        endOffset: text.offsetAt({ line: location.endLine, column: location.endColumn }) + 1,
        newText
    });

    return positioned.sort((left, right) => right.startOffset - left.startOffset)
        .reduce((result, { startOffset, endOffset, newText }) => result.slice(0, startOffset) + newText + result.slice(endOffset), sourceCode);
}

// Avisos ----------------------------------------------------------------------------------------------

test("se avisa de usar lo que ya no se tiene, si es así por todos los caminos", () => {
    const moved = (name, line) => `«${name}» ya no tiene su bloque: se transfirió en ${lineOf(line)}.`;

    expectWarnings([
        [["a = Crear(1)", "b = Transferir(a)", "escribir a.clave"], [moved("a", 2), 3]],
        [["a = Crear(1)", "b = Transferir(a)", "si a == NULO", "    escribir 1"], [moved("a", 2), 3]],
        [["a = Crear(1)", "si 1 > 2", "    b = Transferir(a)", "sino", "    c = Transferir(a)", "a.Ver()"], [moved("a", 5), 6]],
        // Un parámetro o un campo pudo valer NULO, pero sin bloque tampoco se llega a su campo.
        [["a = Buscar(NULO, 1)", "b = Transferir(a)", "si a == NULO", "    escribir 1", "a = Buscar(NULO, 2)", "b = Transferir(a)", "escribir a.clave"], [moved("a", 6), 7]],
        [["a = Crear(1)", "si 1 > 2", "    b = Transferir(a)", "sino", "    LanzarError(\"fin\")", "escribir a.clave"], [moved("a", 3), 6]],
        [["a = Crear(1)", "si 1 > 2", "    LanzarError(\"fin\")", "sino", "    b = Transferir(a)", "escribir a.clave"], [moved("a", 5), 6]],
        // Se dice lo primero que pasó, y una sola vez.
        [["a = Crear(1)", "b = Transferir(a)", "Liberar(b)", "escribir a.clave", "a.Ver()"], [moved("a", 2), 4]],
        // Ya se comprobó que no vale NULO, o se llegó a su bloque.
        [["a = Buscar(NULO, 1)", "si a != NULO", "    b = Transferir(a)", "    escribir a == NULO"], [moved("a", 3), 4]],
        [["a = Buscar(NULO, 1)", "a.Ver()", "b = Transferir(a)", "escribir a == NULO"], [moved("a", 3), 4]],
        [["p = Manual(1)", "Liberar(p)", "escribir p.clave"], [`«p» apunta a un bloque que se liberó en ${lineOf(2)}.`, 3]],
        [["p = Reservar(Entero32, 2)", "q = p", "Liberar(p)", "q[1] = 2"], [`«q» apunta a un bloque que se liberó en ${lineOf(3)}.`, 4]],
        [["p = Manual(1)", "Liberar(p)", "Liberar(p)"], [`«p» ya se liberó en ${lineOf(2)}.`, 3]],
        [["p = Manual(1)", "Liberar(p)", "escribir Tamano(p), Tamano(Nodo)"], [`«p» apunta a un bloque que se liberó en ${lineOf(2)}.`, 3]],
        [["a = Crear(1)", "Liberar(a)", "b = a"], [`«a» apunta a un bloque que se liberó en ${lineOf(2)}.`, 3]],
        [["a = ReservarCompartido(Nodo)", "b = Compartir(a)", "Liberar(a)", "b.clave = 1", "a.clave = 1"], [`«a» dejó de ser dueño de su bloque en ${lineOf(3)}.`, 5]],
        [["p = Reservar(Entero32)", "q = Redimensionar(p, 4)", "q[0] = 1", "p[0] = 1"],
            [`«p» apunta al bloque de antes de «Redimensionar», en ${lineOf(2)}. Usa el puntero que devolvió esa llamada.`, 4]],
        [["a = Crear(1)", "p = Prestar(a)", "FinalizarPrestamo(p)", "escribir p == NULO"], [`«p» es un préstamo que terminó en ${lineOf(3)}.`, 4]]
    ]);

    const [{ related, severity }] = warningsOf(`${HEADER}${main("a = Crear(1)", "b = Transferir(a)", "escribir a.clave")}`);

    assert.deepEqual([related.map(({ message, location }) => [message, location.startLine]), severity], [[["Aquí se transfirió.", FIRST_LINE + 2]], "warning"]);
});

test("se avisa de lo que nunca puede funcionar", () => {
    const owned = "«a» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño.";
    const compared = `${HEADER}Nodo.Igual(otro)\n    retornar este.clave == otro.clave\n${main("a = Crear(1)", "escribir a.Igual(a)")}`;

    // También en lo que recibe un método.
    assert.deepEqual(warningsOf(compared).map(({ code }) => code), ["CLRS_MEMORY_COPY"]);

    expectWarnings([
        [["a = Crear(1)", "b = a"], [`${owned} «Transferir(a)» pasa la propiedad, «Prestar(a)» deja usarlo y «Clonar(a)» crea otro bloque igual.`, 2]],
        [["a = Crear(1)", "Buscar(a, 1)", "a = Crear(2)", "Buscar(a, 2)"],
            [`${owned} «Transferir(a)» pasa la propiedad, «Prestar(a)» deja usarlo y «Clonar(a)» crea otro bloque igual.`, 2],
            [`${owned} «Transferir(a)» pasa la propiedad, «Prestar(a)» deja usarlo y «Clonar(a)» crea otro bloque igual.`, 4]],
        [["a = Crear(1)", "b = Crear(2)", "b.siguiente = a"], [`${owned} «Transferir(a)» pasa la propiedad y «Clonar(a)» crea otro bloque igual.`, 3]],
        [["a = ReservarCompartido(Nodo)", "b = a"],
            ["«a» es dueño de un bloque compartido, y así no se copia. «Compartir(a)» añade otro dueño, «Transferir(a)» pasa el suyo y «Prestar(a)» deja usarlo.", 2]],
        [["p = Reservar(Punto)", "escribir p.clave", "p.Ver()"],
            ["«p» apunta a una estructura «Punto», que no tiene el campo «clave».", 2], ["«p» apunta a una estructura «Punto», que no tiene el método «Ver».", 3]],
        [["n = Reservar(Punto, 3)", "n[1].clave = 3", "(*n).Ver()", "(n + 1).clave = 2"], ["«n[1]» apunta a una estructura «Punto», que no tiene el campo «clave».", 2],
            ["«*n» apunta a una estructura «Punto», que no tiene el método «Ver».", 3], ["«n + 1» apunta a una estructura «Punto», que no tiene el campo «clave».", 4]],
        [["p = Reservar(Entero32)", "p.clave = 1"], ["«p» apunta a un elemento de «Entero32», que no tiene campos.", 2]],
        [["d = Reservar(Entero32, 3)", "d[3] = 1", "escribir d[-1]", "d[2] = 5"],
            ["El índice 3 está fuera del bloque «d», que tiene 3 elementos: del 0 al 2.", 2], ["El índice -1 está fuera del bloque «d», que tiene 3 elementos: del 0 al 2.", 3]],
        [["d = Reservar(Punto)", "d[1].x = 1"], ["El índice 1 está fuera del bloque «d», que tiene 1 elemento: el 0.", 2]],
        [["d = Reservar(Entero8, 3)", "d[0] = 300", "*d = -1.5", "d[1] = 5"], ["«Entero8» guarda enteros de -128 a 127, y recibió 300.", 2],
            ["«Entero8» guarda enteros de -128 a 127, y recibió -1.5. Para quitar los decimales usa «Piso».", 3]],
        // Sin saber a qué apunta, si no cabe en ningún campo que se llame así.
        [["q = Buscar(NULO, 1)", "si q != NULO", "    q.x = \"a\"", "    q.siguiente = 5"], ["«Entero8» guarda enteros de -128 a 127, y recibió una cadena.", 3],
            ["«Puntero» guarda un puntero o NULO, y recibió 5.", 4]],
        [["p = Buscar(NULO, 1)", "si p == NULO", "    escribir p.clave", "sino", "    escribir p.clave"], ["«p» vale NULO aquí: no apunta a ningún bloque.", 3]],
        [["p = Buscar(NULO, 1)", "si p == NULO", "    b = Transferir(p)", "    Liberar(p)", "    escribir p.clave"], ["«p» vale NULO aquí: no apunta a ningún bloque.", 5]],
        [["d = Reservar(Entero32, 2)", "para i = 1 hasta 3", "    mientras i < 0", "        d[5] = 1"], ["El índice 5 está fuera del bloque «d», que tiene 2 elementos: del 0 al 1.", 4]],
        [["a = Crear(1)", "p = Prestar(a)", "p.clave = 2"],
            ["«p» es un préstamo de lectura, que no permite cambiar el bloque. Para eso está «PrestarMutable».", 3]],
        [["Reservar(Nodo)", "ReservarConPropiedad(Nodo)", "p = Reservar(Entero32)", "Redimensionar(p, 4)"],
            ["Nadie guarda este bloque, y no se podrá usar ni liberar. Guárdalo en una variable.", 1],
            ["Nadie guarda este bloque, y se libera al terminar la instrucción.", 2],
            ["Nadie guarda lo que devuelve «Redimensionar», y «p» deja de servir. Guárdalo, como en «p = Redimensionar(p, 10)».", 4]]
    ]);

    // Dentro de una función también, y de `este` se sabe qué es.
    assert.deepEqual(warningsOf(`${HEADER}F()\n    a = Crear(1)\n    p = Prestar(a)\n    retornar p\nNodo.G()\n    escribir este.x\nF()\n`).map(({ message }) => message), [
        "Este préstamo es de «a», que termina con la función. Un préstamo no puede durar más que el dueño: devuelve «a».",
        "«este» apunta a una estructura «Nodo», que no tiene el campo «x»."
    ]);
});

test("no se avisa de lo que puede ser correcto", () => {
    expectWarnings([
        ["l = NULO", "para i = 1 hasta 3", "    x = Crear(i)", "    x.siguiente = Transferir(l)", "    l = Transferir(x)", "a = Prestar(l)", "mientras a != NULO",
            "    escribir a.clave", "    a = Prestar(a.siguiente)", "si l == NULO", "    escribir 1", "b = Buscar(Prestar(l), 2)", "si b != NULO", "    escribir b.clave"],
        ["l = Manual(1)", "mientras l != NULO", "    s = l.siguiente", "    Liberar(l)", "    l = s"],
        ["a = Crear(1)", "si 1 > 2", "    b = Transferir(a)", "escribir a.clave"],
        ["a = Crear(1)", "para i = 1 hasta 1", "    b = Transferir(a)"],
        // En cada vuelta, la misma línea reserva otro bloque.
        ["q = NULO", "para i = 1 hasta 3", "    p = Reservar(Nodo)", "    p.clave = i", "    si q != NULO", "        Liberar(p)", "        escribir q.clave", "    sino", "        q = p"],
        // `Liberar(NULO)` no hace nada, y una función puede devolverlo.
        ["p = Buscar(NULO, 1)", "Liberar(p)", "Liberar(p)"],
        ["a = Crear(1)", "b = Transferir(a)", "a = Crear(2)", "escribir a.clave"],
        ["a = Crear(1)", "b = Transferir(a)", "LanzarError(\"fin\")", "escribir a.clave"],
        ["a = Crear(1)", "si 1 > 2", "    b = Transferir(a)", "    LanzarError(\"fin\")", "escribir a.clave"],
        ["d = Reservar(Entero32, Longitud([1, 2]))", "d[7] = 1", "p = d + 1", "p[-1] = 2"],
        ["p = Buscar(NULO, 1)", "si p != NULO y p.clave > 1", "    escribir 1", "si p == NULO o p.clave > 1", "    escribir 2"],
        ["a = Crear(1)", "f = Buscar", "f(Prestar(a), 1)", "escribir a.clave"],
        // Pudo valer NULO por alguno de los caminos.
        ["a = Crear(1)", "si 1 > 2", "    a = Buscar(NULO, 1)", "b = Transferir(a)", "escribir a == NULO"],
        ["a = Crear(1)", "si 1 > 2", "    b = Transferir(a)", "sino", "    a = Buscar(NULO, 1)", "    b = Transferir(a)", "escribir a == NULO"],
        ["a = Crear(1)", "si 1 > 2", "    a = Buscar(NULO, 1)", "    b = Transferir(a)", "sino", "    b = Transferir(a)", "escribir a == NULO"],
        ["l = NULO", "para i = 1 hasta 2", "    si i > 1", "        escribir l.clave", "    l = Manual(1)"],
        // Aquí no se llega.
        ["p = Buscar(NULO, 1)", "si p == NULO", "    si p != NULO", "        escribir p.clave", "    si p != NULO y p.clave > 1", "        escribir 1"],
        ["p = Reservar(Entero32, 2)", "q = Reservar(Entero32, 2)", "Liberar(p)", "para p = q hasta q", "    escribir 1", "p[-1] = 1"],
        // Compararlo o copiar un puntero manual no llega a su bloque.
        ["a = Crear(1)", "Liberar(a)", "escribir a == NULO", "p = Manual(1)", "Liberar(p)", "q = p"],
        ["d = Reservar(Entero32, 3)", "p = d + 1", "p[-1] = 2"],
        ["a = Crear(1)", "p = Prestar(a)", "c = Clonar(p)", "c.clave = 2", "escribir p.clave"]
    ].map(lines => [lines]));

    for (const [functions, ...expected] of [
        // Quien la llama no sabe si recibe NULO.
        ["Quiza()\n    si 1 > 2\n        retornar Crear(1)\nF()\n    a = Quiza()\n    b = a\n    b = Transferir(a)\n    escribir a == NULO\n"],
        ["Quiza()\n    si 1 > 2\n        LanzarError(\"fin\")\n        retornar NULO\n    retornar Crear(1)\nF()\n    a = Quiza()\n    b = Transferir(a)\n    escribir a == NULO\n", "CLRS_MEMORY_ENDED"],
        // Un parámetro puede ser un préstamo, y el de otra función no es de una variable de ésta.
        ["F(a)\n    retornar Prestar(a)\nG()\n    a = ReservarCompartido(Nodo)\n    retornar Prestar(a)\n"],
        ["F()\n    a = Crear(1)\n    retornar Prestar(a)\nG()\n    retornar F()\n", "CLRS_MEMORY_LOCAL_LOAN"],
        // Con el mismo nombre, un campo admite el valor en una estructura y no en la otra.
        ["Uno\n    v: Entero8\nDos\n    v: Entero32\nF(q)\n    q.v = 300\n"],
        ["Uno\n    v: Entero8\nDos\n    v: Entero32\nF()\n    q = Reservar(Uno)\n    q.v = 300\n", "CLRS_MEMORY_MISFIT"]
    ]) {
        assert.deepEqual(warningsOf(HEADER + functions).map(({ code }) => code), expected, functions);
    }

    // Lo que una prueba espera que falle.
    assert.deepEqual(warningsOf(`incluir "clrs.lib.tst"\n${HEADER}Romper()\n    p = Manual(1)\n    Liberar(p)\n    Liberar(p)\nAfirmarError(Romper, [])\n`), []);
    // Ni de otro archivo, ni si hay errores.
    const files = { "/p/otro.clrs": `${MEM}F()\n    p = Reservar(Entero8)\n    p[3] = 1\n` };

    assert.deepEqual(warningsOf(`incluir "./otro.clrs"\n${MEM}F()\n`, { files }), []);
    // Pero lo que da una función de otro archivo sí se conoce.
    files["/p/otro.clrs"] = `${MEM}Caja\n    ancho: Entero8\nHacer()\n    retornar Reservar(Caja)\n`;
    assert.deepEqual(warningsOf(`incluir "./otro.clrs"\n${MEM}c = Hacer()\nc.ancho = 200\nc[1].ancho = 1\n`, { files }).map(({ code }) => code),
        ["CLRS_MEMORY_MISFIT", "CLRS_MEMORY_INDEX"]);
    assert.deepEqual(warningsOf(`${HEADER}${main("Reservar(Nodo)", "escribir nada")}`), []);
});

/** `CLRS_MEMORY_SEED` elige otra semilla. */
test("un aviso se cumple siempre que el programa llega a esa línea, también con programas al azar", async () => {
    const first = Number(process.env.CLRS_MEMORY_SEED ?? 1);
    const sources = Array.from({ length: 6 }, (_, index) => {
        const random = createRandom(first + index);

        return index < 4 ? createManualProgram(random, 60) : createOwnershipProgram(random, 40).source;
    });
    const results = await Promise.all(sources.map(async source => {
        // Quien espera el error no deja avisar.
        const warnings = warningsOf(source.replace(/AfirmarError\((Caso\d+), \[\]\)/gu, "$1()"));
        const lines = new Set(warnings.filter(({ code }) => code !== "CLRS_MEMORY_UNSTORED").map(({ location }) => location.startLine));
        // Una marca antes y otra después de cada instrucción avisada: la segunda nunca se escribe.
        const marked = source.split("\n").flatMap((line, index) => {
            const [indent] = /^ */u.exec(line);

            return lines.has(index + 1) && !/^\s*(?:si|sino|para|mientras|retornar)\b/u.test(line)
                ? [`${indent}escribir "LLEGA"`, line, `${indent}escribir "SIGUE ${index + 1}"`] : [line];
        });

        return (await run(marked.join("\n"))).output;
    }));

    results.forEach((output, index) => {
        assert.deepEqual(output.filter(line => line.startsWith("SIGUE")), [], `semilla ${first + index}`);
    });
    assert.ok(results.flat().filter(line => line === "LLEGA").length > 100);
});

// Correcciones ----------------------------------------------------------------------------------------------

test("cada forma de usar un bloque con dueño es una corrección, y ninguna se prefiere", () => {
    const plansOf = lines => {
        const sourceCode = `${HEADER}${main(...lines)}`;
        const snapshot = snapshotOf(sourceCode);
        const diagnostics = [...snapshot.diagnostics, ...new MemoryDiagnosticsService().diagnose(snapshot)];

        return new CLRSCorrectionPlanner().planInequivocalCorrections({ sourceCode, diagnostics })
            .map(plan => [plan.title, plan.preferred, applyPlan(sourceCode, plan).split("\n")[plan.diagnosticLocation.startLine - 1].trim()]);
    };

    assert.deepEqual(plansOf(["a = Crear(1)", "Buscar(a, 1)"]), [
        ["Usar «Transferir(a)»", false, "Buscar(Transferir(a), 1)"], ["Usar «Prestar(a)»", false, "Buscar(Prestar(a), 1)"], ["Usar «Clonar(a)»", false, "Buscar(Clonar(a), 1)"]
    ]);
    assert.deepEqual(plansOf(["a = ReservarCompartido(Nodo)", "b = Crear(1)", "b.siguiente = a"]).map(([, , line]) => line), ["b.siguiente = Compartir(a)", "b.siguiente = Transferir(a)"]);
    assert.deepEqual(plansOf(["p = Reservar(Entero32)", "Redimensionar(p, 4)"]), [["Guardar el resultado en «p»", true, "p = Redimensionar(p, 4)"]]);
    // Un nombre parecido, de lo que tiene esa variable o de cualquier estructura.
    assert.deepEqual(plansOf(["p = Reservar(Nodo)", "p.clavee = 1"]), [["Cambiar por «clave»", true, "p.clave = 1"]]);
    assert.deepEqual(plansOf(["p = Reservar(Punto)", "p.Moverr(1)"]), [["Cambiar por «Mover»", true, "p.Mover(1)"]]);
    assert.deepEqual(plansOf(["p = Reservar(Puntoo)"]), [["Cambiar por «Punto»", true, "p = Reservar(Punto)"]]);
});

// Sugerencias y ayuda ----------------------------------------------------------------------------------------

test("tras el punto se sugiere lo de la estructura a la que apunta cada variable", () => {
    const files = { "/p/lib/caja.clrs": `${MEM}Caja\n    ancho: Entero32\nHacer(n)\n    c = Reservar(Caja)\n    c.ancho = n\n    retornar c\n` };
    const service = new LanguageIntelligenceService({ sourceResolver: new MemorySourceResolver(files) });
    const suggest = text => {
        const sourceCode = `incluir "./lib/caja.clrs"\n${HEADER}Pila\n    datos: Puntero\n${text}`;
        const lines = sourceCode.split("\n");
        const line = lines.findLastIndex(item => item.endsWith("."));
        const found = service.getCompletions({ sourceCode, snapshot: { sourceCode: "", sourcePath: MAIN }, position: { line: line + 1, column: lines[line].length + 1 } });

        return [0, 1].map(priority => found.filter(item => item.priority === priority).map(({ label }) => label).join(" "));
    };
    const [node, point, box, all] = ["clave siguiente Ver", "Mover total x", "ancho", "ancho clave datos Mover siguiente total Ver x"];

    for (const [text, likely, others = ""] of [
        ["p = Reservar(Punto)\np.", point],
        ["p = Crear(1)\np.", node],
        ["p = Buscar(Prestar(Crear(1)), 2)\np.", node],
        ["a = Crear(1)\nb = Transferir(a)\nb.", node],
        ["a = Crear(1)\na.siguiente = Crear(2)\nescribir a.siguiente.", node],
        ["a = Reservar(Pila)\na.datos = Reservar(Punto, 3)\na.datos[0].", point],
        ["n = Reservar(Punto, 3)\nn[2].", point],
        ["p = Reservar(Punto)\n(*p).", point],
        ["p = Reservar(Punto, 4)\n(p + 1).", point],
        ["p = Reservar(Punto, 4)\npara i = p hasta p + 3\n    i.", point],
        ["F(z)\n    z.\nF(Reservar(Punto))\n", point],
        ["F(z)\n    z.\n    F(z.siguiente)\nF(Crear(1))\n", node],
        ["Crear(1).", node],
        ["Nodo.Unir(otro)\n    otro.\nCrear(1).Unir(Reservar(Punto))\n", "Mover total x"],
        // Un número o un campo que no es un puntero no cuentan, ni lo que se está escribiendo.
        ["b = Crear(1)\nb = b.clave * 2\nb = b.clave\nb.", node],
        ["p = Crear(1)\np = p.", node],
        ["Nodo.Otro()\n    este.\n", "clave Otro siguiente Ver"],
        ["Nodo.Otro()\n    retornar este\nCrear(1).Otro().", "clave Otro siguiente Ver"],
        ["c = Hacer(1)\nc.", box],
        ["a = ReservarCompartido(Nodo)\nd = ReferenciaDebil(a)\nCompartir(d).", node],
        ["p = Crear(1)\nescribir Longitud(p.", node],
        ["p = Crear(1)\nsi p.clave > 1 y p.", node],
        // Con errores en otra parte.
        ["x = = 3\np = Reservar(Punto)\np.", point],
        // Lo que no se sabe con seguridad deja lo demás al final.
        ["G(z)\n    p = z\n    p = Crear(1)\n    p.\n", node, "ancho datos Mover total x"],
        ["F(z)\n    z.\ng = F\nF(Crear(1))\n", node, "ancho datos Mover total x"],
        ["A = [1]\nA = Crear(1)\nA.", node, "ancho datos Mover total x"],
        ["q = Reservar(Puntero)\nq = Crear(1)\nq[0].", node, "ancho datos Mover total x"],
        // Sin saber nada, todo.
        ["F(z)\n    z.\n", all], ["A = [Crear(1)]\nA[0].", all], ["q = Reservar(Puntero)\nq[0].", all], ["p = NULO\np.", all]
    ]) {
        assert.deepEqual(suggest(text), [likely, others], text);
    }
});

test("la ayuda habla de la estructura de esa variable, y de cómo se escribe en C o en Go", () => {
    const sourceCode = `${MEM}Nodo\n    clave: Entero32\nPunto\n    clave: Real64\nNodo.Ver(n)\n    escribir n\nF(z)\n    escribir z.clave\n${main("p = Reservar(Punto)", "p.clave = 1", "q = Reservar(Nodo)", "q.Ver(1)")}`;
    const hover = (line, column) => {
        const { signature, documentation } = new LanguageIntelligenceService().getHover({ sourceCode, position: { line, column } });

        return [signature, documentation];
    };

    assert.deepEqual(hover(12, 8), ["clave: Real64", "Campo de Punto. Definición: línea 5."]);
    assert.deepEqual(hover(14, 8), ["Nodo.Ver(n)", "Método de Nodo. Definición: línea 6."]);
    assert.match(hover(11, 18)[1], /^Estructura\. .*Definición: línea \d+\.$/u);
    // De un parámetro no se sabe.
    assert.match(hover(9, 17)[1], /^Campo de 2 estructuras/u);
});

// Cambio de nombre y navegación ----------------------------------------------------------------------------------

const RENAMED = `${MEM}Nodo
    clave: Entero32
    siguiente: Puntero
    total: Entero32
Punto
    clave: Real64
    x: Entero32
Nodo.Ver(n)
    escribir este.clave, n
Punto.Ver()
    escribir este.clave
Punto.total()
    retornar este.x
Crear(n)
    r = Reservar(Nodo)
    r.clave = n
    r.siguiente = NULO
    r.total = 0
    retornar r
Sumar(z)
    retornar z.x + z.total()
Principal()
    a = Crear(1)
    a.siguiente = Crear(2)
    a.siguiente.clave = 5
    p = Reservar(Punto)
    p.clave = 1.5
    p.Ver()
    a.Ver(Sumar(p))
    a.total = a.total + Desplazamiento(Nodo.clave) + Tamano(Punto)
`;

function rename(sourceCode, line, column, newName, options) {
    const plan = new RenameService().planRename({ snapshot: snapshotOf(sourceCode, options), position: { line, column }, newName });
    const result = applyPlan(sourceCode, plan);

    assert.deepEqual(snapshotOf(result, options).diagnostics, []);

    return plan.edits.map(({ location }) => location.startLine);
}

test("un campo o un método se renombra sólo donde es de su estructura", () => {
    assert.deepEqual(rename(RENAMED, 3, 6, "valor"), [3, 10, 17, 26, 31]);
    assert.deepEqual(rename(RENAMED, 26, 18, "valor"), [3, 10, 17, 26, 31]);
    assert.deepEqual(rename(RENAMED, 7, 6, "valor"), [7, 12, 28]);
    // Un campo y un método con el mismo nombre no se confunden.
    assert.deepEqual(rename(RENAMED, 5, 6, "suma"), [5, 19, 31, 31]);
    assert.deepEqual(rename(RENAMED, 13, 8, "suma"), [13, 22]);
    assert.deepEqual(rename(RENAMED, 9, 7, "Mostrar"), [9, 30]);
    assert.deepEqual(rename(RENAMED, 29, 8, "Mostrar"), [11, 29]);
    // También puede llamarse como una palabra del lenguaje que no se confunde.
    assert.deepEqual(rename(RENAMED, 4, 6, "y"), [4, 18, 25, 26]);

    const { name, location } = new RenameService().prepareRename({ snapshot: snapshotOf(RENAMED), position: { line: 29, column: 8 } });

    assert.deepEqual([name, location], ["Ver", { startLine: 29, startColumn: 7, endLine: 29, endColumn: 9 }]);
});

test("si no se sabe de qué estructura es un uso, no se renombra nada", () => {
    const uncertain = `${RENAMED}F(k)\n    escribir k.clave, k.siguiente, k.total()\nG(m)\n    escribir m.siguiente\ng = G\nG(Crear(1))\n`;

    for (const [line, column] of [[3, 6], [33, 17]]) {
        assert.throws(() => rename(uncertain, line, column, "valor"), { message: "No se puede renombrar «clave»: en la línea 33 no se sabe si es de «Nodo» o de «Punto»." });
    }
    assert.throws(() => new RenameService().prepareRename({ snapshot: snapshotOf(uncertain), position: { line: 33, column: 17 } }), /en la línea 33 no se sabe/u);
    // Lo que tiene una sola estructura no se confunde, ni un campo con un método.
    assert.deepEqual(rename(uncertain, 4, 6, "proximo"), [4, 18, 25, 26, 33, 35]);
    assert.deepEqual(rename(uncertain, 5, 6, "suma"), [5, 19, 31, 31]);

    for (const [newName, message] of [
        ["siguiente", /«siguiente» ya identifica otro símbolo/u], ["Ver", /«Ver» ya identifica otro símbolo/u], ["si", /«si» es una palabra reservada/u], ["a b", /no es un identificador/u]
    ]) {
        assert.throws(() => rename(RENAMED, 3, 6, newName), message);
    }

    const files = { "/p/caja.clrs": `${MEM}Caja\n    ancho: Entero32\n` };

    assert.throws(() => rename(`incluir "./caja.clrs"\n${MEM}c = Reservar(Caja)\nc.ancho = 1\n`, 4, 4, "largo", { files }), /«ancho» está declarado en caja\.clrs/u);
});

test("«Ir a la definición» y «Buscar referencias» también valen para los campos", () => {
    const index = getSemanticNavigationIndex(snapshotOf(RENAMED));
    const linesOf = found => found.map(({ location }) => location.startLine);

    // Pueden ser de cualquiera que lo tenga.
    assert.deepEqual(linesOf(index.getDefinitionsAt({ line: 17, column: 8 })), [3, 7]);
    assert.deepEqual(linesOf(index.getDefinitionsAt({ line: 18, column: 8 })), [4]);
    assert.deepEqual(linesOf(index.getReferencesAt({ line: 4, column: 6 })), [18, 25, 26]);
    assert.deepEqual(linesOf(index.getReferencesAt({ line: 4, column: 6 }, { includeDefinition: true })), [4, 18, 25, 26]);
    assert.deepEqual([index.getDefinitionsAt({ line: 1, column: 1 }), index.getReferencesAt({ line: 1, column: 1 })], [[], []]);
});

// Fragmentos ----------------------------------------------------------------------------------------------------------

test("los fragmentos de memoria escriben programas que funcionan", async () => {
    const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
    const path = "./extension/snippets/clrs-memory.code-snippets";
    const snippets = read(path.slice(2));
    /** Lo que queda al aceptar lo que propone cada campo. */
    const expand = name => {
        let text = snippets[name].body.join("\n").replaceAll("\t", "    ").replace(/\$\{\d+\|([^,|]+)[^|]*\|\}/gu, "$1");

        while (/\$\{\d+(?::[^${}]*)?\}/u.test(text)) { text = text.replace(/\$\{\d+(?::([^${}]*))?\}/gu, (_, value = "") => value); }

        return text;
    };
    const indent = text => text.split("\n").map(line => line === "" ? "" : `    ${line}`).join("\n");

    assert.ok(read("package.json").contributes.snippets.some(item => item.path === path));
    assert.deepEqual(Object.values(snippets).map(({ prefix }) => prefix),
        ["estructura", "metodo", "recorrerlista", "recorrerprestada", "listaenlazada", "listapropiedad"]);

    const manual = await run(`${MEM}${expand("Lista Enlazada")}\n${expand("Método")}\nPrincipal()\n    lista = Anteponer(Anteponer(NULO, 2), 1)\n${indent(expand("Recorrer Lista"))}\n    lista.Mostrar()\n    LiberarLista(lista)\n    escribir MemoriaEnUso()\n`);
    const owned = await run(`${MEM}${expand("Lista con Propiedad")}\nPrincipal()\n    lista = NULO\n    para i = 1 hasta 2\n        lista = Anteponer(Transferir(lista), i)\n${indent(expand("Recorrer Lista Prestada"))}\n`);
    const structure = await run(`${MEM}${expand("Estructura")}\nescribir Tamano(Nodo)\n`);

    assert.deepEqual([manual.output, manual.errors], [["1", "2", "1", "0"], []]);
    assert.deepEqual([owned.output, owned.errors], [["2", "1"], []]);
    assert.deepEqual([structure.output, structure.errors], [["16"], []]);
});
