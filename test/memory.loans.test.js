import assert from "node:assert/strict";
import test from "node:test";

import { MEMORY_EDITOR_HELP } from "../src/standard-library/memory/MemoryCatalog.js";
import { createMemory, createMemoryFromSource } from "./support/MemoryHarness.js";
import { compile, diagnose, main, MEM, run } from "./support/MemoryPrograms.js";

/** Los préstamos de `clrs.lib.mem`: usar un bloque sin ser su dueño. */

const HEADER = `${MEM}incluir "clrs.lib.std"
Nodo
    clave: Entero32
    siguiente: Puntero
Crear(n)
    x = ReservarConPropiedad(Nodo)
    x.clave = n
    x.siguiente = NULO
    retornar x
Lista(n)
    lista = NULO
    para i = 0 hasta n - 1
        x = Crear(n - i)
        x.siguiente = Transferir(lista)
        lista = Transferir(x)
    retornar lista
Buscar(l, clave)
    mientras l != NULO
        si l.clave == clave
            retornar l
        l = Prestar(l.siguiente)
    retornar NULO
Agregar2(l, clave)
    actual = PrestarMutable(l)
    mientras actual.siguiente != NULO
        actual = PrestarMutable(actual.siguiente)
    actual.siguiente = Crear(clave)
`;
const FIRST_LINE = HEADER.split("\n").length;
const lineOf = line => `la línea ${FIRST_LINE + line}`;
const lent = (name, line, use = "leer") => `${name} está prestado para ${use} desde ${lineOf(line)}. Mientras dure ese préstamo no se puede ` +
    `${use === "leer" ? "cambiar, transferir ni liberar" : "usar de otra forma"}.`;
const readOnly = subject => `${subject} de lectura, que no permite cambiar el bloque. Para eso está «PrestarMutable».`;
const outlives = (event, line) => `${event} desde ${lineOf(line)}. Un préstamo no puede durar más que el dueño.`;
const STORED = "Un préstamo sólo se guarda en una variable: en otro sitio podría durar más que el dueño del bloque. " +
    "«Transferir» pasa la propiedad y «Clonar» crea otro bloque igual.";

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
        const [lines, message, line = lines.length] = cases[index];

        assert.equal(errors[1]?.trim(), message, lines.join("\n"));
        assert.match(errors[2], new RegExp(`ínea ${FIRST_LINE + line}(?:,|$)`, "u"), message);
    });
}

// Qué se puede hacer ----------------------------------------------------------------------------------

test("un préstamo recorre una lista y la cambia sin que su dueño la pierda", () => expectOutput([
    [["l = Lista(3)", "actual = Prestar(l)", "mientras actual != NULO", "    escribir actual.clave", "    actual = Prestar(actual.siguiente)",
        "l.clave = 7", "escribir l.clave, MemoriaEnUso()"], ["1", "2", "3", "7 48"]],
    [["l = Lista(1)", "Agregar2(PrestarMutable(l), 5)", "Agregar2(PrestarMutable(l), 6)", "escribir Buscar(Prestar(l), 6).clave, l.siguiente.clave",
        "p = PrestarMutable(l)", "Agregar2(p, 7)", "p.clave = 0", "b = Transferir(p.siguiente)", "FinalizarPrestamo(p)", "escribir l.clave, l.siguiente, b.clave"],
    ["6 5", "0 NULO 5"]],
    // Varios de lectura a la vez, y su dueño también lee.
    [["l = Lista(2)", "p = Prestar(l)", "q = p", "FinalizarPrestamo(p)", "r = Prestar(q.siguiente)", "s = Prestar(l)", "escribir q.clave, r.clave, l.siguiente.clave, q == l, s.clave"],
    ["1 2 2 VERDAD 1"]],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = PrestarMutable(n)", "RellenarMemoria(p, 4, 3)", "p[1] = *p + 1", "FinalizarPrestamo(p)",
        "q = Prestar(n)", "escribir q[1], *q, Tamano(q), CompararMemoria(q, n, 3)", "c = Clonar(q)", "c[1] = 9", "escribir n[1], c[1]"], ["5 4 12 0", "5 9"]],
    [["p = Prestar(NULO)", "q = PrestarMutable(p)", "FinalizarPrestamo(q)", "escribir p, q"], ["NULO NULO"]]
]));

test("un préstamo termina con su variable, con la instrucción o con otro valor", () => expectOutput([
    [["l = Lista(1)", "si VERDAD", "    p = PrestarMutable(l)", "    p.clave = 2", "escribir l.clave",
        "escribir Prestar(l).clave", "PrestarMutable(l)", "Guardar = Buscar(PrestarMutable(l), 9)", "l.clave = 3", "escribir l.clave"], ["2", "2", "3"]],
    [["l = Lista(1)", "otra = Lista(2)", "p = PrestarMutable(l)", "p = Prestar(otra)", "l.clave = 5", "p = NULO", "otra.clave = 6", "escribir l.clave, otra.clave"], ["5 6"]],
    // Dentro de la misma función da igual cuál se declaró antes.
    [["p = NULO", "l = Lista(1)", "p = Prestar(l)", "escribir p.clave"], ["1"]],
    // Una función entrega lo suyo aunque todavía lo tenga prestado: todo termina ahí.
    [["Hacer()", "    a = Crear(1)", "    u = PrestarMutable(a)", "    u.siguiente = Crear(2)", "    retornar a", "x = Hacer()", "x.clave = 4", "escribir x.clave, x.siguiente.clave"], ["4 2"]],
    [["Buscar(Prestar(Crear(1)), 1)", "escribir MemoriaEnUso()"], ["0"]]
]));

test("uno de escritura se presta a su vez, y espera hasta que termina", async () => {
    await expectOutput([
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = PrestarMutable(p)", "q.clave = 3", "FinalizarPrestamo(q)", "p.clave = p.clave + 1",
            // Si termina antes el primero, el dueño sigue esperando al segundo.
            "r = PrestarMutable(p)", "FinalizarPrestamo(p)", "r.clave = r.clave + 1", "FinalizarPrestamo(r)", "escribir l.clave"], ["5"]]
    ]);
    await expectErrors([
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = PrestarMutable(p)", "escribir p.clave"], lent("«p»", 3, "escribir")],
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = Prestar(p)", "escribir p.clave", "p.clave = 5"], lent("«p»", 3)],
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = PrestarMutable(p)", "FinalizarPrestamo(p)", "escribir l.clave"], lent("«l»", 3, "escribir")],
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = PrestarMutable(p)", "FinalizarPrestamo(q)", "escribir l.clave"], lent("«l»", 2, "escribir")],
        [["l = Lista(1)", "p = PrestarMutable(l)", "q = p"],
            "«p» es un préstamo de escritura, y sólo puede haber uno. «PrestarMutable(p)» lo presta a su vez, y mientras tanto «p» espera."]
    ]);
});

test("una lista larga se recorre prestada, también con recursión", async () => {
    const { output, errors } = await run(`${HEADER}Sumar(p)
    si p == NULO
        retornar 0
    p.clave = p.clave + 1
    retornar p.clave + Sumar(PrestarMutable(p.siguiente))
${main("l = Lista(1500)", "escribir Sumar(PrestarMutable(l))", "larga = Lista(40000)", "p = PrestarMutable(larga)", "mientras p.siguiente != NULO",
        "    p = PrestarMutable(p.siguiente)", "escribir p.clave")}`);

    assert.deepEqual([output, errors], [["1127250", "40000"], []]);
});

// Qué impide un préstamo -----------------------------------------------------------------------------------

test("mientras se lee nadie cambia el bloque, ni lo que posee ni lo que lo contiene", () => expectErrors([
    [["l = Lista(3)", "p = Prestar(l)", "escribir l.clave", "l.clave = 2"], lent("«l»", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "l.siguiente.siguiente.clave = 2"], lent("«l.siguiente.siguiente»", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "q = PrestarMutable(l)"], lent("Este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "q = PrestarMutable(l.siguiente)"], lent("Este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l.siguiente)", "l.clave = 5", "q = PrestarMutable(l)"], lent("Algo que posee este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "b = Transferir(l)"], lent("«l»", 2)],
    [["l = Lista(3)", "p = Prestar(l.siguiente)", "b = Transferir(l)"], lent("Algo que posee «l»", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "b = Transferir(l.siguiente)"], lent("«l»", 2)],
    [["l = Lista(3)", "p = Prestar(l.siguiente)", "b = Transferir(l.siguiente)"], lent("«l.siguiente»", 2)],
    [["l = Lista(3)", "p = Prestar(l.siguiente)", "l.siguiente = NULO"], lent("Este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "Liberar(l)"], lent("Este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l)", "Liberar(l.siguiente)"], lent("Este bloque", 2)],
    [["l = Lista(3)", "p = Prestar(l.siguiente)", "Liberar(l)"], lent("Algo que posee este bloque", 2)],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "n = Redimensionar(n, 9)"], lent("Este bloque", 2)],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "RellenarMemoria(n, 0, 3)"], lent("Este bloque", 2)],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "*n = 1"], lent("«n»", 2)]
]));

test("mientras se escribe nadie más usa el bloque", () => expectErrors([
    ...["escribir l.clave", "l.clave = 2", "escribir (*l).clave"].map(use => [["l = Lista(2)", "p = PrestarMutable(l)", use], lent(use.includes("*") ? "«*l»" : "«l»", 2, "escribir")]),
    ...["q = Prestar(l)", "q = PrestarMutable(l)", "c = Clonar(l)", "Liberar(l)"].map(use => [["l = Lista(2)", "p = PrestarMutable(l)", use], lent("Este bloque", 2, "escribir")]),
    [["l = Lista(2)", "p = PrestarMutable(l.siguiente)", "l.clave = 5", "c = Clonar(l)"], lent("Algo que posee este bloque", 2, "escribir")],
    [["l = Lista(2)", "otra = Crear(1)", "p = PrestarMutable(l.siguiente)", "q = PrestarMutable(otra)", "FinalizarPrestamo(q)", "r = Prestar(l)"],
        lent("Algo que posee este bloque", 3, "escribir")],
    [["l = Lista(2)", "p = PrestarMutable(l.siguiente)", "escribir l.siguiente.clave"], lent("«l.siguiente»", 2, "escribir")],
    [["n = ReservarEnCero(Entero32, 3)", "a = ReservarConPropiedad(Entero32, 3)", "p = PrestarMutable(a)", "CopiarMemoria(n, a, 3)"], lent("Este bloque", 3, "escribir")]
]));

test("con un préstamo de lectura no se cambia nada, tampoco lo que posee el bloque", () => expectErrors([
    [["l = Lista(2)", "p = Prestar(l)", "p.clave = 2"], readOnly("«p» es un préstamo")],
    [["l = Lista(2)", "p = Prestar(l)", "p.siguiente.clave = 2"], readOnly("A «p.siguiente» se llega con un préstamo")],
    [["l = Lista(2)", "p = Prestar(l)", "q = PrestarMutable(p)"], readOnly("Este préstamo es")],
    [["l = Lista(2)", "p = Prestar(l)", "b = Transferir(p.siguiente)"], readOnly("«p» es un préstamo")],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "p[1] = 2"], readOnly("«p» es un préstamo")],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "RellenarMemoria(p, 2, 3)"], readOnly("Este préstamo es")],
    [["n = ReservarConPropiedad(Entero32, 3)", "p = Prestar(n)", "m = ReservarConPropiedad(Entero32, 3)", "CopiarMemoria(p, m, 3)"], readOnly("Este préstamo es")]
]));

test("el dueño no puede terminar antes que el préstamo, y se dice donde termina", () => expectErrors([
    [["p = NULO", "si VERDAD", "    a = Crear(1)", "    p = Prestar(a)", "escribir p.clave"], outlives("«a» termina aquí, y su bloque sigue prestado", 4), 4],
    [["a = Crear(1)", "p = PrestarMutable(a)", "a = NULO"], outlives("«a» recibe otro valor, y su bloque sigue prestado", 2)],
    [["a = Lista(2)", "p = Prestar(a.siguiente)", "a = NULO"], outlives("«a» recibe otro valor, y algo que posee sigue prestado", 2)],
    [["a = Crear(1)", "a = Prestar(a)"], outlives("«a» recibe otro valor, y su bloque sigue prestado", 2)],
    [["p = Prestar(Crear(1))"], outlives("Este bloque termina con la instrucción, porque nadie lo guarda, y sigue prestado", 1)],
    [["p = Prestar(Lista(2).siguiente)"], outlives("Este bloque termina con la instrucción, porque nadie lo guarda, y algo que posee sigue prestado", 1)],
    // Una función no devuelve un préstamo de lo suyo: el error es de su línea, no de quien la llamó.
    [["Mal()", "    a = Crear(1)", "    retornar Prestar(a)", "x = Mal()"], outlives("«a» termina aquí, y su bloque sigue prestado", 3), 3],
    [["Mal()", "    a = Lista(2)", "    p = Prestar(a.siguiente)", "    retornar p", "x = Mal()"], outlives("«a» termina aquí, y algo que posee sigue prestado", 3), 4],
    [["Mal()", "    retornar Prestar(Crear(1))", "x = Mal()"], outlives("Este bloque termina con la instrucción, porque nadie lo guarda, y sigue prestado", 2), 2],
    [["Mal()", "    Dentro()", "        retornar 5", "    a = Crear(Dentro())", "    retornar Prestar(a)", "x = Mal()"], outlives("«a» termina aquí, y su bloque sigue prestado", 5), 5],
    [["Mal(l)", "    retornar Buscar(Prestar(l), 1)", "x = Mal(Lista(2))"], outlives("«l» termina aquí, y su bloque sigue prestado", 2), 2]
]));

test("un préstamo sólo está en una variable, y sólo su dueño termina el bloque", () => expectErrors([
    [["a = Crear(1)", "b = Crear(2)", "b.siguiente = Prestar(a)"], STORED],
    [["a = Crear(1)", "b = Crear(2)", "p = Prestar(a)", "b.siguiente = p"], STORED],
    [["a = Crear(1)", "b = Lista(2)", "p = PrestarMutable(a)", "b.siguiente.siguiente = p"], STORED],
    [["a = Crear(1)", "A = [Prestar(a)]"], STORED],
    [["a = Crear(1)", "p = Prestar(a)", "A = []", "A[0] = p"], STORED],
    [["a = Crear(1)", "p = Prestar(a)", "Liberar(p)"], "«Liberar» necesita el dueño del bloque, y recibió un préstamo. «FinalizarPrestamo» lo termina sin liberar el bloque."],
    [["n = ReservarConPropiedad(Entero32)", "p = PrestarMutable(n)", "p = Redimensionar(p, 3)"], "«Redimensionar» necesita el dueño del bloque, y recibió un préstamo."],
    [["a = Crear(1)", "p = Prestar(a)", "b = Transferir(p)"], "«p» es un préstamo: sólo el dueño del bloque puede pasar la propiedad."],
    [["a = Lista(2)", "p = Prestar(a)", "b = p.siguiente"], "«p.siguiente» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño. " +
        "«Transferir(p.siguiente)» pasa la propiedad, «Prestar(p.siguiente)» deja usarlo y «Clonar(p.siguiente)» crea otro bloque igual."],
    [["a = ReservarConPropiedad(Entero32, 3)", "p = Prestar(a)", "q = Direccion(p[1])"],
        "«p» es un préstamo, y no da punteros a sus elementos, que podrían usarse después de liberarlo. Usa sus índices, como en «p[1]»."],
    [["m = Reservar(Nodo)", "p = Prestar(m)"], "«Prestar» necesita un bloque con propiedad, y éste es de la memoria manual: su puntero se copia con «=»."],
    [["a = Crear(1)", "FinalizarPrestamo(a)"], "«FinalizarPrestamo» necesita la variable que guarda el préstamo, como en «FinalizarPrestamo(p)»."]
]));

test("un préstamo que terminó no se puede usar", () => expectErrors(
    ["escribir p.clave", "escribir p", "escribir p == NULO", "q = p", "q = Prestar(p)", "FinalizarPrestamo(p)", "Buscar(p, 1)", "escribir p[0].clave", "c = Clonar(p)"].map(use =>
        [["a = Crear(1)", "p = Prestar(a)", "FinalizarPrestamo(p)", use], `«p» es un préstamo que terminó en ${lineOf(3)}.`])
));

test("si algo falla, se explica ese error, y los préstamos terminan igual", async () => {
    const { output, errors } = await run(`incluir "clrs.lib.tst"\n${HEADER}comun = Lista(2)
Fallar()
    a = Crear(1)
    p = Prestar(a)
    q = PrestarMutable(comun)
    si VERDAD
        b = Crear(2)
        r = Prestar(b)
        LanzarError("primero")
FallarSuelto()
    escribir PrestarMutable(comun).clave + Longitud(5)
Terminar()
    p = NULO
    si VERDAD
        a = Crear(1)
        b = Crear(2)
        p = Prestar(a)
${main("escribir AfirmarError(Fallar, [])", "AfirmarError(FallarSuelto, [])", "comun.clave = 8", "escribir comun.clave, MemoriaEnUso()", "AfirmarError(Terminar, [])", "escribir MemoriaEnUso()")}`);

    assert.deepEqual([output, errors], [["primero", "8 32", "32"], []]);
});

// Lo demás ----------------------------------------------------------------------------------------------------

test("la memoria con préstamos funciona a partir de su fuente, sin nada de sus módulos", () => {
    for (const { memory, types, owners } of [createMemory(), createMemoryFromSource()]) {
        const scope = owners.openOwners();
        const owner = scope.set("a", memory.reserve(types.INTEGER_32, 2, { isOwned: true, place: 1 }));
        const writer = scope.set("p", memory.lend(owner, true, 2));

        memory.write(writer, 0, 5, "p");
        assert.throws(() => memory.read(owner, 0, "a"), /«a» está prestado para escribir desde la línea 2/u);
        memory.finishLoan(writer, 3);
        assert.equal(String(writer), "préstamo terminado");
        assert.throws(() => memory.sizeOf(writer, "Tamano"), /es un préstamo que terminó en la línea 3/u);
        assert.equal(memory.read(owner, 0, "a"), 5);
        scope.close();
        assert.equal(memory.measure().inUse, 0);
    }
});

test("el editor señala lo que nunca se puede prestar, y explica cada función", () => {
    const messages = (...lines) => diagnose(HEADER + lines.join("\n")).map(({ code, message }) => [code, message]);

    assert.deepEqual(messages("a = Crear(1)", "p = Prestar(a.siguiente)", "q = PrestarMutable(p)", "FinalizarPrestamo(q)", "r = Prestar(NULO)", "s = Prestar(Crear(1))"), []);
    for (const name of ["Prestar", "PrestarMutable", "FinalizarPrestamo"]) {
        assert.deepEqual(messages("n = 5", `${name}(n)`), [["CLRS_OWNER_EXPECTED", "«n» es un número, y sólo se prestan los bloques con propiedad."]]);
        assert.match(MEMORY_EDITOR_HELP[name].documentation, /En Rust/u);
    }
});

test("una función que no usa bloques con dueño vuelve a quien llamó como siempre", () => {
    const functions = source => {
        const code = compile(source);

        return code.slice(code.lastIndexOf("// MEMORY"));
    };

    assert.doesNotMatch(functions(`${MEM}F(n)\n    retornar n\n${main("p = Reservar(Entero32)", "Liberar(p)", "escribir F(1)")}`), /locateRuntimeError|abandon/u);
    assert.match(functions(`${MEM}F(p)\n    retornar p[0]\n${main("a = ReservarConPropiedad(Entero32)", "a[0] = 1", "escribir F(Prestar(a))")}`), /locateRuntimeError/u);
});
