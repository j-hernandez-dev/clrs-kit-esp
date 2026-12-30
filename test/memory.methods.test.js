import assert from "node:assert/strict";
import test from "node:test";

import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { createTargetLocator } from "../src/requirements/LinkTargets.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { applyIntent, openDiagram } from "./support/DiagramEditContrast.js";
import { createMemory } from "./support/MemoryHarness.js";
import { compile, diagnose, MAIN, main, MEM, run } from "./support/MemoryPrograms.js";
import { programReader } from "./support/ProgramReader.js";

/** Los métodos de las estructuras: `Persona.CumplirAnios()`, `este` y `p.CumplirAnios()`. */

const HEADER = `${MEM}incluir "clrs.lib.std"
Nodo
    clave: Entero32
    siguiente: Puntero
Punto
    x: Entero32
    z: Entero32
Manual(n)
    p = Reservar(Nodo)
    p.clave = n
    p.siguiente = NULO
    retornar p
Crear(n)
    p = ReservarConPropiedad(Nodo)
    p.clave = n
    p.siguiente = NULO
    retornar p
Nuevo(n)
    p = ReservarCompartido(Nodo)
    p.clave = n
    p.siguiente = NULO
    retornar p
Nodo.Mostrar()
    escribir "nodo", este.clave
Nodo.Poner(n)
    este.clave = n
Nodo.Clave()
    retornar este.clave
Nodo.Mismo()
    retornar este
Nodo.Largo()
    si este.siguiente == NULO
        retornar 1
    retornar 1 + este.siguiente.Largo()
Nodo.Agregar(nodo)
    si este.siguiente == NULO
        este.siguiente = Transferir(nodo)
    sino
        este.siguiente.Agregar(Transferir(nodo))
Nodo.Probar()
    otro = Crear(4)
    otro.siguiente = Crear(5)
    otro = Transferir(otro.siguiente)
    otro.Mostrar()
Nodo.Copiar()
    q = este
Nodo.CopiarEn(nodo)
    nodo.siguiente = este
Nodo.Soltar()
    este.siguiente.siguiente = NULO
Punto.Mostrar()
    escribir "punto", este.x, este.z
Punto.Mover(dx, dz)
    este.x = este.x + dx
    este.z = este.z + dz
`;
const lineIn = text => HEADER.split("\n").indexOf(text) + 1;
const FIRST_LINE = HEADER.split("\n").length;
const lineOf = line => `la línea ${FIRST_LINE + line}`;

async function expectOutput(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}escribir MemoriaEnUso()\n`)));

    results.forEach(({ status, output, errors }, index) => {
        const [lines, expected] = cases[index];

        assert.deepEqual([output, errors, status], [[...expected, "0"], [], 0], lines.join("\n"));
    });
}

/** Cada caso: las líneas de `Principal`, el mensaje y la línea donde ocurre; sin ella, la última. */
async function expectErrors(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}`)));

    results.forEach(({ errors }, index) => {
        const [lines, message, line = FIRST_LINE + lines.length] = cases[index];

        assert.equal(errors[1]?.trim(), message, lines.join("\n"));
        assert.match(errors[2], new RegExp(`ínea ${line}(?:,|$)`, "u"), message);
    });
}

const snapshotOf = sourceCode => {
    const { ast } = parseSource(sourceCode);

    return { ok: true, sourceCode, ast, semanticModel: new SemanticAnalyzer().analyze(ast) };
};

// Llamar --------------------------------------------------------------------------------------------

test("un método trabaja con la estructura con la que se le llama, y se elige al ejecutar", () => expectOutput([
    [["p = Manual(5)", "p.Mostrar()", "p.Poner(7)", "escribir p.Clave(), -p.Clave(), p.Mismo() == p, p.Mismo().clave", "p.Mismo().siguiente = Manual(2)",
        "escribir p.Largo(), p.siguiente.Clave()", "Liberar(p.siguiente)", "Liberar(p)"], ["nodo 5", "7 -7 VERDAD 7", "2 2"]],
    // Dos estructuras tienen un método que se llama igual.
    [["a = Manual(1)", "b = Reservar(Punto)", "b.x = 1", "b.z = 2", "b.Mover(3, 4)", "A = [a, b]", "para i = 0 hasta 1", "    A[i].Mostrar()", "Liberar(a)", "Liberar(b)"],
        ["nodo 1", "punto 4 6"]],
    // `este` puede ser un elemento de un bloque de varias.
    [["n = Reservar(Punto, 3)", "n[2].x = 1", "n[2].z = 1", "n[2].Mover(1, 1)", "(n + 2).Mostrar()", "q = Reservar(Puntero)", "*q = n + 2", "(*q).Mostrar()", "q[0].Mostrar()",
        "Liberar(q)", "Liberar(n)"], ["punto 2 2", "punto 2 2", "punto 2 2"]],
    // Un argumento que falta es NULO, como en una función.
    [["p = Reservar(Punto)", "p.x = 1", "p.z = 1", "p.Mover(1, 0)", "p.Mover(1, 1)", "p.Mostrar()", "Liberar(p)"], ["punto 3 2"]]
]));

test("con propiedad, llamar a un método no entrega el bloque", () => expectOutput([
    [["a = Crear(1)", "a.Poner(4)", "a.Mostrar()", "a.Agregar(Crear(2))", "a.Agregar(Crear(3))", "escribir a.Largo(), a.siguiente.siguiente.Clave(), MemoriaEnUso()",
        "a.siguiente = NULO", "escribir a.Largo(), MemoriaEnUso()"], ["nodo 4", "3 3 48", "1 16"]],
    // Lo que da una función y nadie guarda termina con la instrucción.
    [["Crear(9).Mostrar()", "escribir Crear(8).Clave(), MemoriaEnUso()", "escribir MemoriaEnUso()"], ["nodo 9", "8 16", "0"]],
    // Con el dueño y con un préstamo de lectura a la vez se lee, y con uno de escritura se cambia.
    [["a = Crear(1)", "p = Prestar(a)", "p.Mostrar()", "a.Mostrar()", "FinalizarPrestamo(p)", "p = PrestarMutable(a)", "p.Poner(3)", "p.Mostrar()"], ["nodo 1", "nodo 1", "nodo 3"]],
    // Con varios dueños, y con una referencia débil.
    [["a = Nuevo(1)", "b = Compartir(a)", "b.Poner(6)", "a.Mostrar()", "d = ReferenciaDebil(a)", "d.Poner(8)", "a.Mostrar()", "escribir ContarReferencias(a)"], ["nodo 6", "nodo 8", "2"]],
    // Uno que ya terminó no cuenta, y otros bloques pueden terminar mientras tanto.
    [["a = Nuevo(1)", "a.siguiente = Nuevo(2)", "a.Mostrar()", "b = Nuevo(3)", "p = Prestar(b)", "a = NULO", "p.Probar()"], ["nodo 1", "nodo 5"]]
]));

test("en un programa sólo con métodos, el uso de un bloque también termina a tiempo", async () => {
    const structure = `${MEM}Punto\n    x: Entero32\nPunto.Poner(n)\n    este.x = n\nPunto.Dar()\n    b = ReservarConPropiedad(Punto)\n    b.x = este.x\n    retornar b\n`;
    const results = await Promise.all([
        // Con una referencia débil, y con un elemento de un bloque de varias.
        ["a = ReservarCompartido(Punto)", "d = ReferenciaDebil(a)", "d.Poner(4)", "escribir a.x", "a = NULO", "escribir EstaVigente(d)"],
        ["n = ReservarConPropiedad(Punto, 3)", "n[2].Poner(5)", "escribir n[2].x", "n = NULO", "escribir MemoriaEnUso()"]
    ].map(lines => run(structure + main(...lines))));

    assert.deepEqual(results.map(({ output, errors }) => [output, errors]), [[["4", "FALSO"], []], [["5", "0"], []]]);
    // Lo que da un método y nadie guarda también es de la función que lo llama.
    assert.match(compile(`${structure}F(p)\n    p.Dar()\n${main("p = Reservar(Punto)", "p.x = 1", "F(p)")}`)
        .split("function $clrs$0$f$46(").at(-1).split("\nfunction ")[0], /locateRuntimeError/u);
});

test("`retornar este` lo presta con el permiso de quien llamó", async () => {
    await expectOutput([
        [["a = Crear(1)", "a.Mismo().Poner(5)", "a.Mismo().Mismo().Mostrar()", "q = a.Mismo()", "q.Poner(6)", "FinalizarPrestamo(q)", "p = Prestar(a)", "a.Mismo().Mostrar()", "p.Mismo().Mostrar()"],
            ["nodo 5", "nodo 6", "nodo 6"]],
        [["a = Crear(1)", "a.siguiente = Crear(2)", "p = Prestar(a.siguiente)", "a.Mismo().Mostrar()"], ["nodo 1"]]
    ]);
    await expectErrors([
        [["a = Crear(1)", "q = a.Mismo()", "a.Mostrar()"],
            `«a» está prestado para escribir desde la línea ${lineIn("    retornar este")}. Mientras dure ese préstamo no se puede usar de otra forma.`],
        [["a = Crear(1)", "p = Prestar(a)", "p.Mismo().Poner(3)"],
            "El método se llamó con un préstamo de lectura, que no permite cambiar el bloque. Para eso está «PrestarMutable».", lineIn("    este.clave = n")]
    ]);
});

test("un método espera si alguno de los que se llaman igual puede esperar", async () => {
    const { output, errors } = await run(`${MEM}A
    n: Entero32
B
    n: Entero32
A.Leer()
    n = 0
    leer n
    este.n = n
B.Leer()
    este.n = 1
B.Doble()
    retornar este.n * 2
Usar(x)
    x.Leer()
    escribir x.n
${main("a = Reservar(A)", "b = Reservar(B)", "Usar(b)", "Usar(a)", "escribir b.Doble() + a.n", "Liberar(a)", "Liberar(b)")}`, { input: "7\n" });

    assert.deepEqual([output.map(line => line.replace("> ", "")), errors], [["1", "7", "9"], []]);
});

// Mientras dura -------------------------------------------------------------------------------------------

test("mientras un método está en marcha nadie le quita su bloque", async () => {
    const running = (name, line) => `${name} tiene en marcha el método que se llamó en la línea ${line}. Hasta que termine no se puede transferir ni liberar.`;
    const results = await Promise.all([
        // Un hijo que se quita de su padre: si nadie más lo tiene, terminaría a la mitad.
        `${HEADER}${main("padre = Nuevo(1)", "hijo = Nuevo(2)", "padre.siguiente = Compartir(hijo)", "hijo.siguiente = ReferenciaDebil(padre)", "hijo.Soltar()",
            "escribir ContarReferencias(hijo), hijo.Clave()", "padre.siguiente = Transferir(hijo)", "padre.siguiente.Soltar()")}`,
        `${HEADER}raiz = Crear(4)\nNodo.F()\n    raiz.clave = 9\n    este.Mostrar()\n    Liberar(raiz)\n${main("raiz.F()")}`,
        `${HEADER}raiz = Crear(4)\nNodo.F()\n    b = Transferir(raiz)\n${main("raiz.F()")}`,
        // También si es de algo que posee.
        `${HEADER}raiz = Crear(4)\nNodo.F()\n    Liberar(raiz)\n${main("raiz.siguiente = Crear(5)", "raiz.siguiente.F()")}`,
        `${HEADER}raiz = Crear(4)\nNodo.F()\n    Liberar(raiz)\n${main("raiz.siguiente = Nuevo(5)", "raiz.siguiente.siguiente = Crear(6)", "raiz.siguiente.siguiente.F()")}`,
        `${HEADER}raiz = Crear(4)\nNodo.F()\n    raiz.siguiente.siguiente = NULO\n${main("raiz.siguiente = Crear(5)", "raiz.siguiente.siguiente = Nuevo(6)", "raiz.siguiente.siguiente.F()")}`
    ].map(source => run(source)));

    assert.deepEqual(results.map(({ output, errors }) => [output, errors[1]?.trim()]), [
        [["1 2"], running("Este bloque", FIRST_LINE + 8)],
        [["nodo 9"], running("Este bloque", FIRST_LINE + 6)],
        [[], running("«raiz»", FIRST_LINE + 4)],
        [[], running("Algo que posee este bloque", FIRST_LINE + 5)],
        [[], running("Algo que posee este bloque", FIRST_LINE + 6)],
        [[], running("Este bloque", FIRST_LINE + 6)]
    ]);
});

test("`este` no se guarda en otro sitio, y el mensaje dice qué usar", () => {
    const only = ways => `«este» sólo se usa mientras dura el método, y así no se copia: ${ways}.`;
    const clone = "«Clonar(este)» crea otro bloque igual";

    return expectErrors([
        [["a = Crear(1)", "a.Copiar()"], only(`«Prestar(este)» y «PrestarMutable(este)» lo prestan y ${clone}`), lineIn("    q = este")],
        [["a = Crear(1)", "b = Crear(2)", "a.CopiarEn(PrestarMutable(b))"], only(clone), lineIn("    nodo.siguiente = este")],
        [["a = Nuevo(1)", "b = Nuevo(2)", "a.CopiarEn(Prestar(b))"],
            only(`«Compartir(este)» añade otro dueño, «ReferenciaDebil(este)» apunta a él sin serlo y ${clone}`), lineIn("    nodo.siguiente = este")]
    ]);
});

test("`este` se puede pasar, prestar, compartir y señalar", async () => {
    const { output, errors } = await run(`${HEADER}raiz = Crear(7)
Nodo.Comparar()
    Mirar(este)
Mirar(x)
    raiz.clave = 8
    escribir x.clave == raiz.clave
Sumar(x)
    x.clave = x.clave + 1
    x.Mostrar()
Nodo.Todo(otro)
    Sumar(este)
    p = Prestar(este)
    escribir p.clave, este.clave
    otro.siguiente = ReferenciaDebil(este)
    q = Compartir(este)
    escribir ContarReferencias(este)
Nodo.Interna()
    Ver()
        escribir "dentro", este.clave
    Ver()
Nodo.Liberarse()
    Liberar(este)
${main("a = Nuevo(1)", "b = Nuevo(2)", "a.Todo(b.Mismo())", "escribir b.siguiente.clave, ContarReferencias(a)", "a.Interna()", "m = Manual(5)", "Sumar(m)", "m.Liberarse()", "b = NULO", "a = NULO", "raiz.Comparar()", "escribir MemoriaEnUso()")}`);

    assert.deepEqual([output, errors], [["nodo 2", "2 2", "2", "2 1", "dentro 2", "nodo 6", "VERDAD", "16"], []]);
});

// Errores al ejecutar -----------------------------------------------------------------------------------------

test("una llamada que no se puede hacer dice por qué", () => expectErrors([
    [["p = Prestar(NULO)", "p.Mostrar()"], "«p» vale NULO: no apunta a ninguna estructura, y no se puede llamar a «Mostrar»."],
    [["p = Manual(1)", "p.siguiente.Mostrar()"], "«p.siguiente» vale NULO: no apunta a ninguna estructura, y no se puede llamar a «Mostrar»."],
    [["p = Reservar(Punto)", "p.Largo()"], "«p» apunta a una estructura «Punto», que no tiene el método «Largo». Tiene «Mostrar» y «Mover»."],
    [["p = Reservar(Entero32)", "p.Mostrar()"], "«p» apunta a un elemento de «Entero32», que no tiene métodos."],
    [["p = Reservar(Puntero)", "p.Mostrar()"], "«p» apunta a un puntero, no a una estructura. El método de aquello a lo que lleva es «(*p).Mostrar()»."],
    [["p = Manual(1)", "A = [p, 5]", "A[1].Mostrar()"], "«A[1]» es un número y no tiene métodos: sólo los tiene un puntero a una estructura."],
    [["p = Manual(1)", "Liberar(p)", "p.Mostrar()"], `«p» apunta a un bloque que se liberó en ${lineOf(2)}. Se había reservado en la línea ${lineIn("    p = Reservar(Nodo)")}.`],
    [["n = Reservar(Punto, 3)", "(n + 3).Mostrar()"], "«(n + 3).Mostrar()» está fuera del bloque, que tiene 3 elementos: del 0 al 2. «n + 3» apunta justo después del último."],
    [["a = Crear(1)", "b = Transferir(a)", "a.Mostrar()"], `«a» ya no tiene su bloque: se transfirió en ${lineOf(2)}.`],
    // Sus argumentos se calculan antes de empezar.
    [["a = Crear(1)", "a.Agregar(Transferir(a))"], `«a» ya no tiene su bloque: se transfirió en ${lineOf(2)}.`],
    [["a = Crear(1)", "p = Prestar(a)", "a.Poner(3)"],
        `«este» está prestado para leer desde ${lineOf(2)}. Mientras dure ese préstamo no se puede cambiar, transferir ni liberar.`, lineIn("    este.clave = n")]
]));

test("lo que sólo puede hacer el dueño no se hace con `este`", async () => {
    const results = await Promise.all(["b = Transferir(este)", "Liberar(este)", "FinalizarPrestamo(este)"].map(line =>
        run(`${HEADER}Nodo.F()\n    ${line}\n${main("a = Crear(1)", "a.F()")}`)));

    assert.deepEqual(results.map(({ errors }) => errors[1].trim()), [
        "«este» es un préstamo: sólo el dueño del bloque puede pasar la propiedad.",
        "«Liberar» necesita el dueño del bloque, y recibió un préstamo.",
        "«FinalizarPrestamo» no termina el uso de un bloque por un método: termina con él."
    ]);
});

test("un método sin punteros en la memoria usa un bloque sin copiarlo, y lo deja como estaba", () => {
    const { memory, types, owners } = createMemory();
    const scope = owners.openOwners();
    const owner = scope.set("a", memory.reserve(types.INTEGER_32, 2, { isOwned: true }, 1));
    const outer = memory.receive(owner, "a", 2);
    const inner = memory.receive(outer, "este", 3);

    // Los dos cambian el bloque, y su dueño también.
    [outer, inner, owner].forEach((pointer, index) => memory.write(pointer, 0, index, "p"));
    assert.deepEqual(memory.describeLoan(owner), { place: "la línea 2", isPart: false, isMethod: true });
    memory.endLoan(outer);
    // Uno que terminó no se usa, pero el que empezó en él sigue.
    assert.throws(() => memory.read(outer, 0, "este"), /es un préstamo que terminó/u);
    assert.equal(memory.read(inner, 0, "este"), 2);
    memory.endLoan(inner);
    assert.equal(memory.describeLoan(owner), null);
    scope.close();
    assert.equal(memory.measure().inUse, 0);
});

// El editor -------------------------------------------------------------------------------------------------------

const PERSON = `${MEM}Persona\n    edad: Entero32\n`;

test("declarar mal un método explica qué falta", () => {
    for (const [lines, expected] of [
        ["Persna.F()\n    escribir 1", "«F» sería un método de «Persna», pero no hay ninguna estructura que se llame así. ¿Quisiste escribir «Persona»?"],
        ["Persona.edad()\n    escribir 1", "«edad» ya es un campo de «Persona». El método necesita otro nombre."],
        ["Persona.F()\n    escribir 1\nPersona.F()\n    escribir 2", "El método «Persona.F» ya fue declarado."],
        ["G()\n    Persona.F()\n        escribir 1\n    escribir 2\nG()", "Un método se declara en el nivel principal del archivo: «Persona.F» va sin sangría."],
        ["Persona.F(este)\n    escribir 1", "«este» no se escribe entre los parámetros: un método siempre lo tiene."],
        ...["este = 5", "leer este", "para este = 1 hasta 3\n        escribir 1"].map(line =>
            [`Persona.F()\n    ${line}`, "«este» es la estructura con la que se llamó al método, y no se cambia. Usa otra variable."]),
        ["Persona.F()\n    escribir este[\"x\"]", "El índice de «este» debe ser un número entero, y es una cadena."],
        ["escribir este.edad", "«este» sólo existe dentro de un método, como «Persona.Mostrar()»."],
        ["Persona.F()\nescribir 1", "«Persona» es una estructura, y sus métodos se llaman con un puntero a una, como «persona.F()». " +
            "Para declarar uno, sus instrucciones van debajo con sangría."],
        ["Persona.F\n    escribir 1", "Si «Persona.F» es un método, faltan sus paréntesis: «Persona.F()»."]
    ]) {
        assert.deepEqual(diagnose(`${PERSON}${lines}\n`).map(({ message }) => message), [expected], lines);
    }
    assert.deepEqual(diagnose("Persona.F()\n    escribir 1\n").map(({ message }) => message),
        ["Los métodos son de «clrs.lib.mem». Para declarar «Persona.F», agrega «incluir \"clrs.lib.mem\"» al inicio del archivo."]);
});

test("una llamada que siempre fallaría se señala en el editor", () => {
    const saludar = "Persona.Saludar()\n    retornar 5\nContar(p, n)\n    retornar p.edad + n\np = Reservar(Persona)\n";

    for (const [line, expected] of [
        ["p.Saluda()", "Ninguna estructura tiene el método «Saluda». ¿Quisiste escribir «Saludar»?"],
        ["p.Contar(2)", "Ninguna estructura tiene el método «Contar». Hay una función que se llama así: «Contar(p, 2)»."],
        ["Saludar(p)", "«Saludar» es un método de «Persona», y se llama con un puntero: «p.Saludar()»."],
        ["escribir Saludar()", "«Saludar» es un método de «Persona», y se llama con un puntero: «persona.Saludar()»."],
        ["escribir p.edad()", "«edad» es un campo, no un método: se usa sin paréntesis, como «p.edad»."],
        ["f = p.Saludar", "«Saludar» es un método, y sólo se puede llamar: «p.Saludar()». No se guarda ni se pasa a otra función."],
        ["escribir Persona.Saludar(p)", "«Persona» es una estructura, y sus métodos se llaman con un puntero a una, como «persona.Saludar()»."],
        ["f = Persona.Saludar", "«Persona» es una estructura, y sus métodos se llaman con un puntero a una, como «persona.Saludar()»."],
        ["n = 5\nn.Saludar()", "«n» es un número y no tiene métodos: sólo los tiene un puntero a una estructura."],
        ["escribir p.Saludar().edad", "«p.Saludar()» es un número o NULO y no tiene campos: sólo los tiene un puntero a una estructura."],
        ["escribir \"a\".longitud()", "La longitud se obtiene con una función: «Longitud(\"a\")»."],
        ["b = Transferir(p.Saludar())", "Lo que devuelve «Saludar» todavía no tiene dueño: se guarda o se pasa sin «Transferir»."],
        ["p.Saludar", "«p.Saludar» solo no es una instrucción. Para llamar a un método faltan sus paréntesis: «p.Saludar()»."],
        ["p.Saludar().edad", "«p.Saludar().edad» solo no es una instrucción. Para llamar a un método faltan sus paréntesis: «p.Saludar().edad()»."],
        ["(p)", "Una línea que empieza con «(» no es una instrucción. Si continúa la expresión anterior, enciérrala toda entre paréntesis."],
        ["q.Saludar()", "«q» no existe todavía. Antes de usar sus campos hay que reservarlo, como en «q = Reservar(Persona)»."],
        ["p.Saludar() = 5", "Un valor se guarda en una variable, en una posición o en un campo."],
        ["leer p.Saludar()", "Un valor se guarda en una variable, en una posición o en un campo."],
        ["p.(5)", "Después de «.» va el nombre de un campo o de un método, pero se encontró «(»."]
    ]) {
        assert.deepEqual(diagnose(`${PERSON}${saludar}${line}\n`).map(({ message }) => message), [expected], line);
    }
    // `este` es un nombre como los demás fuera de un método.
    assert.deepEqual(diagnose(`${PERSON}F(este)\n    este = este + 1\n    retornar este\nescribir F(1)\n`), []);
    assert.deepEqual(diagnose("p = 1\np.F().G()\n").map(({ message }) => message),
        ["«p.F().G()» llama a un método de una estructura, y es de «clrs.lib.mem». Para usarlo, agrega «incluir \"clrs.lib.mem\"» al inicio del archivo."]);
});

test("un método va en el archivo de su estructura, y se usa desde los que lo incluyen", async () => {
    const files = {
        "/p/lib/circulo.clrs": `${MEM}Circulo\n    radio: Entero32\nCirculo.Area()\n    retornar 3 * este.radio * este.radio\nCirculo.Romper()\n    este.radio = 0.5\n`,
        "/p/lib/cuadro.clrs": `${MEM}Cuadro\n    lado: Entero32\nCuadro.Area()\n    retornar este.lado * este.lado\nVer(figura)\n    escribir figura.Area()\n`,
        "/p/lib/otro.clrs": `${MEM}Circulo\n    radio: Entero32\nCirculo.Area()\n    retornar 1\n`
    };
    const both = `incluir "./lib/circulo.clrs"\nincluir "./lib/cuadro.clrs"\n${MEM}`;
    const create = ["c = Reservar(Circulo)", "c.radio = 2"];
    const errorsOf = source => {
        try {
            new CompilationService({ sourceResolver: new MemorySourceResolver(files) }).prepareSource(source, MAIN);
        } catch (error) {
            return error.diagnostics.map(({ message }) => message);
        }

        return [];
    };
    const used = await run(both + main(...create, "d = Reservar(Cuadro)", "d.lado = 3", "Ver(c)", "Ver(d)", "Liberar(c)", "Liberar(d)"), { files });
    const broken = await run(both + main(...create, "c.Romper()"), { files });

    // `Ver` está en un archivo que no conoce el círculo.
    assert.deepEqual([used.output, used.errors], [["12", "9"], []]);
    assert.match(broken.errors[2], /Archivo lib\/circulo\.clrs, línea 7/u);
    assert.deepEqual(errorsOf(`${both}Circulo.Doble()\n    retornar 1\n`), [
        "Los métodos de una estructura van en su mismo archivo, y «Circulo» está en lib/circulo.clrs. Aquí puedes usar una función que reciba un puntero a ella."
    ]);
    // De dos estructuras iguales se avisa una vez.
    assert.deepEqual(errorsOf(`incluir "./lib/circulo.clrs"\nincluir "./lib/otro.clrs"\n`), ["La estructura «Circulo» de lib/otro.clrs choca con la de lib/circulo.clrs."]);
    files["/p/lib/ve.clrs"] = `${MEM}Ver(figura)\n    escribir figura.Area()\n`;
    assert.deepEqual(errorsOf(`incluir "./lib/circulo.clrs"\nincluir "./lib/ve.clrs"\n`), [
        "En el archivo incluido «./lib/ve.clrs»: El método «Area» es de la estructura «Circulo» de lib/circulo.clrs, que este archivo no incluye."
    ]);
});

const DOCUMENT = `${MEM}Persona.Cumplir(n)
    este.edad = este.edad + n
    este.
Persona
    edad: Entero32
Punto
    x: Entero32
Punto.Cumplir(n, m)
    escribir este.x
Persona.Ver()
    escribir 1
Principal()
    p = Reservar(Persona)
    p.Cumplir(2, 3)
    p.
    p.Conectar(1, 2, 3)
`;
const lineWith = text => DOCUMENT.split("\n").findIndex(line => line === text) + 1;

test("tras el punto se sugieren los métodos, y los de `este` son los de su estructura", () => {
    const service = new LanguageIntelligenceService();
    const at = (line, column) => ({ sourceCode: DOCUMENT, position: { line, column } });
    const labels = (line, column) => service.getCompletions(at(line, column)).map(({ label, kind, parameters }) => `${kind} ${label}(${parameters.join(", ")})`);
    const call = lineWith("    p.Cumplir(2, 3)");

    assert.deepEqual(labels(lineWith("    este."), 10), ["method Cumplir(n)", "field edad()", "method Ver()"]);
    // Los de la estructura que tiene esa variable. Sin saberlo, de varios con el mismo nombre se
    // escriben los parámetros que tienen todos.
    assert.deepEqual(labels(lineWith("    p."), 7), ["method Cumplir(n)", "field edad()", "method Ver()"]);
    assert.deepEqual(service.getCompletions({ sourceCode: `${DOCUMENT}F(z)\n    z.`, position: { line: DOCUMENT.split("\n").length + 1, column: 7 } })
        .map(({ label, parameters }) => `${label}(${parameters.join(", ")})`), ["Cumplir(n)", "edad()", "Ver()", "x()"]);
    assert.equal(service.getCompletions(at(call, 9))[0].insertAsReference, true);

    const hover = (line, column) => service.getHover(at(line, column));

    assert.deepEqual([hover(2, 11).signature, hover(2, 11).documentation], ["Persona.Cumplir(n)", "Método de Persona. Definición: línea 2."]);
    assert.match(hover(2, 3).documentation, /^Estructura\./u);
    assert.equal(hover(3, 6).documentation, "La estructura con la que se llamó a este método de Persona. Definición: línea 2.");
    assert.equal(hover(call, 9).signature, "Persona.Cumplir(n)");
    // De dos iguales vale el primero; el segundo es un error.
    assert.match(service.getHover({ sourceCode: `${PERSON}Persona.F()\n    p.F()\nPersona.F()\n    p.F()\n`, position: { line: 5, column: 7 } }).documentation, /^Método de Persona/u);
    // No recibe un tipo por llamarse como una función que sí lo recibe.
    assert.ok(service.getCompletions({ sourceCode: `${PERSON}p = 1\np.Reservar(`, position: { line: 5, column: 12 } }).some(({ label }) => label === "p"));
    assert.deepEqual(service.getSignatureHelp(at(call, 15)).parameters.map(({ label }) => label), ["n"]);
    // Un método que no existe no es la función de biblioteca con su nombre.
    assert.deepEqual(service.getInlayHints({ sourceCode: DOCUMENT }).map(({ functionName, parameterName }) => `${functionName} ${parameterName}`), ["Reservar tipo", "Cumplir n"]);
    assert.deepEqual(new SemanticTokenService().getDocumentTokens({ sourceCode: DOCUMENT })
        .filter(({ location }) => [2, call, lineWith("    p.Conectar(1, 2, 3)")].includes(location.startLine)).map(({ name, type }) => `${name}:${type}`),
    ["Persona:struct", "Cumplir:method", "n:parameter", "p:variable", "Cumplir:method", "p:variable", "Conectar:method"]);
});

const PROGRAM = `${PERSON}Persona.Cumplir(n)  // sube
    este.edad = este.edad + n
    este.Ver()
Persona.Ver()
    escribir este.edad
Principal()
    p = Reservar(Persona)
    p.Cumplir(2)
    p.Ver()
`;

test("el esquema, la navegación y los requisitos usan el nombre completo", async () => {
    const snapshot = snapshotOf(PROGRAM);
    const index = getSemanticNavigationIndex(snapshot);
    const at = (line, column) => ({ line, column });
    const rename = position => new RenameService().planRename({ snapshot, position, newName: "Otra" });

    assert.deepEqual(index.localDocumentSymbols.map(({ name, detail, children }) => `${name}${detail} ${children.map(child => child.name)}`),
        ["Personaestructura edad", "Persona.Cumplir(n) n", "Persona.Ver() ", "Principal() p"]);
    assert.deepEqual(index.getDefinitionsAt(at(6, 11)).map(({ location }) => [location.startLine, location.startColumn]), [[7, 9]]);
    assert.deepEqual(index.getReferencesAt(at(7, 10)).map(({ location }) => location.startLine), [6, 12]);
    assert.equal(createTargetLocator(PROGRAM, await programReader.readFunctions(PROGRAM))(PROGRAM.indexOf("    este.Ver()")).functionName, "Persona.Cumplir");

    // La estructura se renombra también en sus métodos; `este` es siempre `este`.
    assert.deepEqual(rename(at(4, 2)).edits.map(({ location }) => location.startLine), [2, 4, 7, 10]);
    assert.throws(() => rename(at(5, 6)), /No hay un símbolo que pueda renombrarse/u);
});

test("el formato, el diagrama y la complejidad admiten los métodos", () => {
    const messy = PROGRAM.replace("Persona.Cumplir(n)", "Persona . Cumplir( n )").replace("p.Cumplir(2)", "p .Cumplir( 2 )");
    const { capture, model } = openDiagram(PROGRAM);
    const edit = (label, values) => {
        const node = getDiagramEntities(model).find(item => item.label === label && item.identity.editable && !item.identity.readOnly);
        const intent = values === null ? createDiagramNodeDeleteIntent(node) : createDiagramNodeEditIntent(Object.entries(values)
            .reduce((draft, [name, value]) => updateDiagramNodeEditorDraft(draft, name, value), createDiagramNodeEditorDraft(node)));

        return applyIntent(PROGRAM, capture, intent);
    };
    const { ast, semanticModel } = snapshotOf(PROGRAM);
    const { functions } = complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(ast, { semanticModel }));

    assert.equal(new CLRSFormatter().format(messy, { ast: parseSource(messy).ast }), PROGRAM);
    assert.deepEqual(getDiagramNodes(model).filter(({ type }) => type === "start" || type === "call").map(({ label }) => label),
        ["Persona.Cumplir(n)", "este.Ver()", "Persona.Ver()", "Principal()", "p.Cumplir(2)", "p.Ver()", "Inicio", "Principal()"]);
    assert.equal(edit("p.Cumplir(2)", { arguments: "5" }), PROGRAM.replace("p.Cumplir(2)", "p.Cumplir(5)"));
    assert.equal(edit("Persona.Cumplir(n)", { parameters: "n, m" }), PROGRAM.replace("Cumplir(n)", "Cumplir(n, m)"));
    assert.equal(edit("p.Ver()", null), PROGRAM.replace("    p.Ver()\n", ""));

    assert.deepEqual(functions.map(({ name, worst }) => [name, worst.conclusion.notation]),
        [["Persona.Cumplir", "Θ(1)"], ["Persona.Ver", "Θ(1)"], ["Principal", "Θ(1)"]]);
    assert.match(functions[2].worst.original.text, /TPersona\.Cumplir\(p, 2\)/u);
});

test("un programa sin métodos se genera igual, y uno con ellos no vigila lo que nadie posee", () => {
    const own = source => { const code = compile(source); return code.slice(code.lastIndexOf("// MEMORY")); };
    const structure = `${PERSON}${main("p = Reservar(Persona)", "Liberar(p)")}`;
    const manual = own(`${PERSON}Persona.F(n)\n    este.edad = n\n${main("p = Reservar(Persona)", "p.F(1)", "Liberar(p)")}`);
    const owned = own(`${PERSON}Persona.F(n)\n    este.edad = n\nPersona.G()\n    escribir 1\n${main("p = ReservarConPropiedad(Persona)", "p.F(1)")}`);

    assert.match(own(structure), /defineStructure_\w+\("Persona", \[\["edad", Entero32\]\]\);/u);
    assert.doesNotMatch(manual, /openOwners|unowned|passed/u);
    // Sólo `este` del que se llama con un bloque con propiedad, y `p`.
    assert.deepEqual([...owned.matchAll(/\.set\("(\w+)"/gu)].map(([, name]) => name), ["este", "p"]);
});
