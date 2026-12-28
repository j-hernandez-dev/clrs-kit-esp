import assert from "node:assert/strict";
import test from "node:test";

import { createMemory, createMemoryFromSource } from "./support/MemoryHarness.js";
import { compile, diagnose, main, MEM, run } from "./support/MemoryPrograms.js";

/** La propiedad compartida de `clrs.lib.mem`: un bloque con varios dueños, y las referencias débiles. */

const HEADER = `${MEM}incluir "clrs.lib.std"
Nodo
    clave: Entero32
    siguiente: Puntero
Crear(n)
    x = ReservarConPropiedad(Nodo)
    x.clave = n
    x.siguiente = NULO
    retornar x
Nuevo(n)
    x = ReservarCompartido(Nodo)
    x.clave = n
    x.siguiente = NULO
    retornar x
Guardar(x)
    escribir "guarda", x.clave
Persona
    edad: Entero32
    padre: Puntero
    hijos: Puntero
Nacer(edad)
    p = ReservarCompartido(Persona)
    p.edad = edad
    p.padre = NULO
    p.hijos = NULO
    retornar p
`;
const FIRST_LINE = HEADER.split("\n").length;
const lineOf = line => `la línea ${FIRST_LINE + line}`;
/** Donde se reservan los bloques de `Nuevo`. */
const NEW_LINE = HEADER.split("\n").indexOf("    x = ReservarCompartido(Nodo)") + 1;
const IS_ALIVE = "«EstaVigente» lo dice antes de usar una referencia débil.";
const copied = (name, isStored = false) => `«${name}» es dueño de un bloque compartido, y así no se copia. «Compartir(${name})» añade otro dueño` +
    `${isStored ? "" : `, «Prestar(${name})» deja usarlo`} y «Transferir(${name})» pasa el suyo.`;
const lent = (name, line, use = "leer") => `${name} está prestado para ${use} desde ${lineOf(line)}. Mientras dure ese préstamo no se puede ` +
    `${use === "leer" ? "cambiar, transferir ni liberar" : "usar de otra forma"}.`;
const notShared = (name, kind) => `«${name}» necesita un bloque compartido, y éste ${kind}. Se reserva con «ReservarCompartido».`;

/** Al terminar nunca queda nada, tampoco en el aviso. */
async function expectOutput(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}escribir MemoriaEnUso()\n`)));

    results.forEach(({ status, output, errors }, index) => {
        const [lines, expected] = cases[index];

        assert.deepEqual([output, errors, status], [[...expected, "0"], [], 0], lines.join("\n"));
    });
}

/** Cada caso: las líneas de `Principal`, cuya última falla, y el mensaje. */
async function expectErrors(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}`)));

    results.forEach(({ errors }, index) => {
        const [lines, message] = cases[index];

        assert.equal(errors[1]?.trim(), message, lines.join("\n"));
        assert.match(errors[2], new RegExp(`ínea ${FIRST_LINE + lines.length}(?:,|$)`, "u"), message);
    });
}

// Varios dueños ---------------------------------------------------------------------------------------

test("un bloque compartido se libera con su último dueño, y todos ven lo mismo", () => expectOutput([
    [["a = Nuevo(1)", "b = Compartir(a)", "escribir ContarReferencias(a), a == b, MemoriaEnUso()", "b.clave = 5", "escribir a.clave", "a = NULO",
        "escribir b.clave, ContarReferencias(b), MemoriaEnUso()", "b = NULO", "escribir MemoriaEnUso()"], ["2 VERDAD 16", "5", "5 1 16", "0"]],
    // Una llamada, un bloque de código y `Liberar` también terminan dueños; lo suelto, su instrucción.
    [["a = Nuevo(1)", "Guardar(Compartir(a))", "Guardar(Prestar(a))", "Compartir(a)", "si VERDAD", "    b = Compartir(a)", "    escribir ContarReferencias(b)",
        "c = Compartir(a)", "Liberar(a)", "escribir ContarReferencias(c), Compartir(c).clave, ContarReferencias(c)"], ["guarda 1", "guarda 1", "2", "1 1 2"]],
    // `Transferir` pasa un dueño, y no cambia cuántos hay, aunque el bloque esté prestado.
    [["a = Nuevo(1)", "b = Compartir(a)", "p = Prestar(a)", "c = Transferir(a)", "escribir ContarReferencias(p), c.clave", "c = Transferir(c)", "a = Compartir(b)",
        "a = Compartir(a)", "escribir ContarReferencias(c)"], ["2 1", "3"]],
    // Dos listas que terminan igual.
    [["cola = Nuevo(9)", "x = Nuevo(1)", "x.siguiente = Compartir(cola)", "z = Crear(2)", "z.siguiente = Transferir(cola)", "escribir ContarReferencias(x.siguiente)",
        "x = NULO", "escribir z.siguiente.clave, ContarReferencias(z.siguiente), MemoriaEnUso()"], ["2", "9 1 32"]],
    [["n = ReservarCompartido(Entero32, 3)", "RellenarMemoria(n, 2, 3)", "m = Compartir(n)", "m[1] = 7", "escribir n[1], *n, Tamano(m)"], ["7 2 12"]],
    [["a = Prestar(NULO)", "escribir Compartir(a), ReferenciaDebil(a), EstaVigente(a)"], ["NULO NULO FALSO"]]
]));

test("un dueño que sale de un campo a mitad de una instrucción no termina, y otro que se pierde sí", async () => {
    const helpers = `Nodo.Recibir(x)
    este.clave = este.clave + x.clave
    retornar ContarReferencias(x)
Vaciar(a)
    a.siguiente = NULO
    retornar 5
`;
    const start = ["a = Nuevo(1)", "a.siguiente = Nuevo(2)", "b = Compartir(a.siguiente)"];
    const [received, inside, replaced] = await Promise.all([
        // Lo que va delante del punto se lee antes que los argumentos.
        [...start, "escribir a.siguiente.Recibir(Transferir(a.siguiente)), b.clave, a.siguiente == NULO, ContarReferencias(b)"],
        [...start, "a.siguiente.siguiente = Transferir(a.siguiente)", "escribir b == b.siguiente, a.siguiente == NULO", "b.siguiente = NULO"],
        [...start, "a.siguiente.clave = Vaciar(PrestarMutable(a))"]
    ].map(lines => run(`${HEADER}${helpers}${main(...lines)}`)));

    assert.deepEqual([received.output, received.errors], [["2 4 VERDAD 1"], []]);
    assert.deepEqual([inside.output, inside.errors], [["VERDAD VERDAD"], []]);
    assert.equal(replaced.errors[1].trim(), "«a.siguiente» dejó de ser dueño de su bloque cuando terminó o recibió otro valor.");
});

test("clonar hace otro bloque, y de los compartidos que contiene añade un dueño", () => expectOutput([
    [["u = Crear(1)", "u.siguiente = Nuevo(2)", "v = Clonar(u)", "escribir u == v, u.siguiente == v.siguiente, ContarReferencias(u.siguiente)", "u = NULO",
        "escribir v.siguiente.clave, MemoriaEnUso()"], ["FALSO VERDAD 2", "2 32"]],
    [["a = Nuevo(1)", "a.siguiente = ReferenciaDebil(a)", "b = Clonar(a)", "b.clave = 2", "escribir ContarReferencias(a), ContarReferencias(b), a.clave, b.siguiente == a"],
        ["1 1 1 VERDAD"]]
]));

test("una lista compartida muy larga se libera sin agotar la pila", async () => {
    const { output, errors } = await run(HEADER + main(
        "lista = NULO", "para i = 1 hasta 100000", "    x = Nuevo(i)", "    x.siguiente = Transferir(lista)", "    lista = Transferir(x)",
        "otra = Compartir(lista.siguiente)", "p = Prestar(otra)", "lista = NULO", "escribir p.clave, MemoriaEnUso()", "p = NULO", "otra = NULO", "escribir MemoriaEnUso()"
    ));

    assert.deepEqual([output, errors], [["99999 1599984", "0"], []]);
});

// Referencias débiles -----------------------------------------------------------------------------------

test("una referencia débil llega al bloque sin ser su dueña", () => expectOutput([
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "e = d", "e.clave = 6", "escribir a.clave, ContarReferencias(a), EstaVigente(d), d == a", "a = NULO",
        "escribir EstaVigente(d), EstaVigente(e), ContarReferencias(d), d == NULO, MemoriaEnUso()", "a = Nuevo(2)", "escribir d == a"],
    ["6 1 VERDAD VERDAD", "FALSO FALSO 0 FALSO 0", "FALSO"]],
    // De ella sale otro dueño.
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "b = Compartir(d)", "a = NULO", "escribir EstaVigente(d), b.clave, ContarReferencias(d)"], ["VERDAD 1 1"]],
    // Se guarda donde no cabe un dueño: en un arreglo o en un bloque manual.
    [["a = Nuevo(3)", "A = [ReferenciaDebil(a)]", "m = Reservar(Nodo)", "m.siguiente = A[0]", "escribir A[0].clave + m.siguiente.clave", "Liberar(m)"], ["6"]],
    [["d = ReferenciaDebil(Nuevo(1))", "escribir EstaVigente(d)"], ["FALSO"]],
    // Lo que se saca por medio de ella tiene dueño.
    [["a = Nuevo(1)", "a.siguiente = Nuevo(2)", "d = ReferenciaDebil(a)", "b = Transferir(d.siguiente)", "p = Prestar(d)", "escribir b.clave, a.siguiente, p.clave"], ["2 NULO 1"]]
]));

test("un hijo señala a su padre sin que ninguno se quede sin liberar", () => expectOutput([
    [["padre = Nacer(50)", "padre.hijos = Nacer(20)", "padre.hijos.padre = ReferenciaDebil(padre)", "hijo = Compartir(padre.hijos)", "escribir hijo.padre.edad, MemoriaEnUso()",
        "padre = NULO", "escribir EstaVigente(hijo.padre), hijo.edad, MemoriaEnUso()"], ["50 48", "FALSO 20 24"]]
]));

test("los bloques que se poseen entre sí se quedan sin liberar, y el aviso los distingue", async () => {
    const advice = many => `  ${many ? "Son bloques compartidos que se poseen entre sí, y nunca se quedan" : "Un bloque compartido se posee a sí mismo, y nunca se queda"} sin dueños. ` +
        "«ReferenciaDebil» apunta a un bloque sin ser su dueño.";
    const cycle = (blocks, bytes, line, count = 1) => [`⚠ Quedó memoria sin liberar en un ciclo: ${blocks}, ${bytes} bytes.`, `  Línea ${line}: ${blocks}, ${bytes} bytes`, advice(count > 1)];
    // Lo que ya se liberó dentro de él no cuenta.
    const alone = await run(HEADER + main("n = ReservarCompartido(Puntero, 2)", "n[0] = Compartir(n)", "n[1] = Nuevo(1)", "Liberar(n[1])"));
    // De un ciclo puede colgar algo que también se queda, y un dueño que termina no se cuenta.
    const both = await run(HEADER + main("a = Nuevo(1)", "b = Nuevo(2)", "a.siguiente = Compartir(b)", "b.siguiente = Compartir(a)", "u = Crear(3)", "u.siguiente = Compartir(a)",
        "m = Reservar(Entero32)"));
    const hanging = await run(HEADER + main("a = Nuevo(1)", "a.siguiente = ReservarConPropiedad(Puntero, 2)", "RellenarMemoria(a.siguiente, NULO, 2)", "a.siguiente[1] = Compartir(a)", "a.siguiente[0] = Nuevo(2)"));

    assert.deepEqual([alone.output, alone.errors], [[], cycle("1 bloque", 16, FIRST_LINE + 1)]);
    assert.deepEqual(both.errors, [
        "⚠ Quedó memoria sin liberar: 1 bloque, 4 bytes.", `  Línea ${FIRST_LINE + 7}: 1 bloque, 4 bytes`, "  «Liberar» libera un bloque cuando ya no se necesita.",
        ...cycle("2 bloques", 32, NEW_LINE, 2)
    ]);
    assert.deepEqual(hanging.errors, [
        "⚠ Quedó memoria sin liberar en un ciclo: 3 bloques, 48 bytes.", `  Línea ${NEW_LINE}: 2 bloques, 32 bytes`, `  Línea ${FIRST_LINE + 2}: 1 bloque, 16 bytes`, advice(true)
    ]);
});

// Préstamos ------------------------------------------------------------------------------------------------

test("cada bloque compartido lleva sus propios préstamos", async () => {
    await expectOutput([
        // El de lectura de un nodo no impide cambiar el siguiente, que puede tener otros dueños.
        [["u = Crear(1)", "u.siguiente = Nuevo(2)", "p = Prestar(u)", "p.siguiente.clave = 7", "escribir u.siguiente.clave"], ["7"]],
        // Uno de escritura cambia, saca o termina lo que hay en su bloque.
        [["u = Crear(1)", "u.siguiente = Nuevo(2)", "p = PrestarMutable(u)", "p.siguiente = NULO", "escribir MemoriaEnUso()", "p.siguiente = Nuevo(3)",
            "b = Transferir(p.siguiente)", "escribir b.clave, p.siguiente"], ["16", "3 NULO"]],
        // Termina un dueño de algo prestado, y queda otro.
        [["u = Crear(1)", "u.siguiente = Nuevo(2)", "a = Compartir(u.siguiente)", "p = Prestar(a)", "u = NULO", "escribir p.clave, ContarReferencias(p)"], ["2 1"]],
        [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "PrestarMutable(d).clave = 8", "p = Prestar(a)", "q = p", "FinalizarPrestamo(p)", "escribir q.clave"], ["8"]],
        // Lo que ya se liberó no cuenta para saber qué se quedaría sin dueños.
        [["u = Crear(1)", "u.siguiente = Crear(2)", "u.siguiente.siguiente = Nuevo(3)", "Liberar(u.siguiente)", "a = Nuevo(4)", "p = Prestar(a)", "u = NULO",
            "escribir MemoriaEnUso()"], ["16"]]
    ]);
    await expectErrors([
        [["a = Nuevo(1)", "b = Compartir(a)", "p = Prestar(a)", "b.clave = 3"], lent("«b»", 3)],
        [["a = Nuevo(1)", "b = Compartir(a)", "p = PrestarMutable(a)", "escribir b.clave"], lent("«b»", 3, "escribir")],
        [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "p = Prestar(d)", "d.clave = 3"], lent("«d»", 3)],
        [["a = Nuevo(1)", "p = Prestar(a)", "p.clave = 3"], "«p» es un préstamo de lectura, que no permite cambiar el bloque. Para eso está «PrestarMutable»."],
        // Quitar un dueño cambia el bloque que lo guarda.
        [["u = Crear(1)", "u.siguiente = Nuevo(2)", "p = Prestar(u)", "Liberar(u.siguiente)"], lent("Este bloque", 3)],
        [["u = Crear(1)", "u.siguiente = Nuevo(2)", "p = Prestar(u)", "a = Transferir(u.siguiente)"], lent("«u»", 3)],
        [["n = ReservarConPropiedad(Puntero)", "n[0] = Nuevo(1)", "n = Redimensionar(n, 2)", "p = Prestar(n)", "Liberar(n[0])"], lent("Este bloque", 4)],
        [["a = Nuevo(1)", "p = PrestarMutable(a)", "q = p"],
            "«p» es un préstamo de escritura, y sólo puede haber uno. «PrestarMutable(p)» lo presta a su vez, y mientras tanto «p» espera."]
    ]);
});

test("el último dueño no termina mientras algo de su bloque siga prestado", () => expectErrors([
    [["a = Nuevo(1)", "b = Compartir(a)", "p = Prestar(a)", "a = NULO", "b = NULO"],
        `«b» recibe otro valor, y su bloque sigue prestado desde ${lineOf(3)}. Un préstamo no puede durar más que el dueño.`],
    [["a = Nuevo(1)", "p = Prestar(a)", "Liberar(a)"], lent("Este bloque", 2)],
    // Los dos dueños están dentro de lo que termina.
    [["u = ReservarConPropiedad(Puntero, 2)", "u[0] = Nuevo(1)", "u[1] = Compartir(u[0])", "p = Prestar(u[1])", "u = NULO"],
        `«u» recibe otro valor, y algo que posee sigue prestado desde ${lineOf(4)}. Un préstamo no puede durar más que el dueño.`],
    // Más adentro, antes o después de otro que no es compartido.
    [["u = Crear(1)", "u.siguiente = Nuevo(2)", "u.siguiente.siguiente = Crear(3)", "p = Prestar(u.siguiente.siguiente)", "u.siguiente = NULO"], lent("Algo que posee este bloque", 4)],
    [["u = Crear(1)", "u.siguiente = Nuevo(2)", "u.siguiente.siguiente = Crear(3)", "p = Prestar(u.siguiente.siguiente)", "u = NULO"],
        `«u» recibe otro valor, y algo que posee sigue prestado desde ${lineOf(4)}. Un préstamo no puede durar más que el dueño.`],
    [["u = Crear(1)", "u.siguiente = Crear(2)", "u.siguiente.siguiente = Nuevo(3)", "p = PrestarMutable(u.siguiente.siguiente)", "u = NULO"],
        `«u» recibe otro valor, y algo que posee sigue prestado desde ${lineOf(4)}. Un préstamo no puede durar más que el dueño.`]
]));

// Errores ----------------------------------------------------------------------------------------------------

test("un dueño no se copia: en cada sitio donde se guardaría hay que elegir", () => expectErrors([
    [["a = Nuevo(1)", "b = a"], copied("a")],
    [["a = Nuevo(1)", "Guardar(a)"], copied("a")],
    [["a = Nuevo(1)", "b = Crear(2)", "b.siguiente = a"], copied("a", true)],
    [["a = Nuevo(1)", "a.siguiente = Nuevo(2)", "d = ReferenciaDebil(a)", "b = d.siguiente"], copied("d.siguiente")],
    [["n = ReservarCompartido(Puntero)", "n[0] = Nuevo(1)", "a = Crear(2)", "a.siguiente = ReferenciaDebil(n)", "b = a.siguiente[0]"], copied("a.siguiente[0]")],
    [["a = Nuevo(1)", "A = [Compartir(a)]"], "Un arreglo no puede ser dueño de un bloque, porque no tiene un final donde liberarlo. Guárdalo en una variable, o en un campo o " +
        "una posición de un bloque con propiedad."],
    [["a = Nuevo(1)", "m = Reservar(Nodo)", "m.siguiente = Compartir(a)"], "Un bloque de la memoria manual no puede ser dueño de otro, porque sólo termina si el programa lo libera. " +
        "Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad."]
]));

test("un dueño que terminó no se puede usar, aunque el bloque siga con otro", () => expectErrors([
    [["a = Nuevo(1)", "b = Compartir(a)", "Liberar(a)", "escribir a.clave"], `«a» dejó de ser dueño de su bloque en ${lineOf(3)}.`],
    [["a = Nuevo(1)", "b = Compartir(a)", "Liberar(a)", "Liberar(a)"], `Este puntero dejó de ser dueño de su bloque en ${lineOf(3)}.`],
    [["a = Nuevo(1)", "Liberar(a)", "c = Compartir(a)"], `Este puntero dejó de ser dueño de su bloque en ${lineOf(2)}.`],
    [["a = Nuevo(1)", "b = Transferir(a)", "escribir a.clave"], `«a» ya no tiene su bloque: se transfirió en ${lineOf(2)}.`],
    [["u = Crear(1)", "u.siguiente = Nuevo(2)", "b = Compartir(u.siguiente)", "Liberar(u.siguiente)", "v = Clonar(u)"],
        `«Clonar» copia también lo que posee el bloque, y una parte ya no es suya: la dejó en ${lineOf(4)}.`]
]));

test("una referencia débil a un bloque que ya no existe dice cómo saberlo antes", () => expectErrors([
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "a = NULO", "escribir d.clave"],
        `«d» apunta a un bloque que se liberó solo, cuando su último dueño terminó o recibió otro valor. Se había reservado en la línea ${NEW_LINE}. ${IS_ALIVE}`],
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "Liberar(a)", "d.clave = 2"],
        `«d» apunta a un bloque que se liberó en ${lineOf(3)}. Se había reservado en la línea ${NEW_LINE}. ${IS_ALIVE}`],
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "Liberar(a)", "b = Compartir(d)"],
        `Este bloque ya se liberó en ${lineOf(3)}. Se había reservado en la línea ${NEW_LINE}. ${IS_ALIVE}`]
]));

test("cada función dice qué necesita", () => expectErrors([
    [["a = Crear(1)", "b = Compartir(a)"], notShared("Compartir", "tiene un solo dueño")],
    [["a = Reservar(Nodo)", "b = ReferenciaDebil(a)"], notShared("ReferenciaDebil", "es de la memoria manual")],
    [["a = Crear(1)", "escribir ContarReferencias(a)"], notShared("ContarReferencias", "tiene un solo dueño")],
    [["a = Prestar(NULO)", "escribir ContarReferencias(a)"], "«ContarReferencias» necesita un puntero, y recibió NULO."],
    [["a = Nuevo(1)", "escribir EstaVigente(a)"], "«EstaVigente» necesita una referencia débil, y recibió un dueño, que siempre tiene su bloque."],
    [["a = Nuevo(1)", "p = Prestar(a)", "escribir EstaVigente(p)"], "«EstaVigente» necesita una referencia débil, y recibió un préstamo."],
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "b = Transferir(d)"], "«d» es una referencia débil, que no tiene la propiedad: se copia con «=»."],
    [["a = Nuevo(1)", "d = ReferenciaDebil(a)", "Liberar(d)"], "«Liberar» necesita un dueño del bloque, y recibió una referencia débil."],
    [["a = Nuevo(1)", "a = Redimensionar(a, 2)"], "«Redimensionar» no cambia un bloque compartido, porque sus otros dueños se quedarían con el anterior."],
    [["n = ReservarCompartido(Entero32, 2)", "d = ReferenciaDebil(n)", "q = Direccion(d[1])"],
        "«d» es una referencia débil, y no da punteros a sus elementos, que podrían usarse después de liberarlo. Usa sus índices, como en «d[1]»."]
]));

test("si algo falla, los dueños terminan igual", async () => {
    const { output, errors } = await run(`incluir "clrs.lib.tst"\n${HEADER}comun = Nuevo(4)
Fallar()
    a = Compartir(comun)
    b = Nuevo(2)
    b.siguiente = Compartir(a)
    p = Prestar(b)
    LanzarError("primero")
Terminar()
    p = NULO
    si VERDAD
        a = Nuevo(1)
        p = Prestar(a)
${main("escribir AfirmarError(Fallar, []), ContarReferencias(comun), MemoriaEnUso()", "AfirmarError(Terminar, [])", "escribir MemoriaEnUso()")}`);

    assert.deepEqual([output, errors], [["primero 1 16", "16"], []]);
});

// Lo demás ----------------------------------------------------------------------------------------------------

test("los bloques compartidos funcionan a partir de su fuente, sin nada de sus módulos", () => {
    for (const { memory, types, owners } of [createMemory(), createMemoryFromSource()]) {
        const scope = owners.openOwners();
        const first = scope.set("a", memory.reserve(types.POINTER, 1, { isShared: true }, 1));
        const second = scope.set("b", memory.share(first));
        const weak = memory.weaken(first);

        assert.throws(() => memory.write(first, 0, second, "a"), /ya tiene un dueño, y no puede tener dos/u);
        memory.write(first, 0, memory.share(second), "a");
        assert.equal(memory.countOwners(weak), 3);
        memory.release(first, 2);
        assert.deepEqual([String(first), String(weak), memory.isAlive(weak)], ["ya no es dueño", String(second), true]);
        assert.deepEqual([memory.isSame(first, second), memory.isSame(weak, second), memory.isSame(first, first)], [false, true, true]);
        scope.close();
        assert.deepEqual([memory.isAlive(weak), memory.countOwners(weak), memory.findCycles().size], [true, 1, 1]);

        // Lo que nadie llegó a guardar no es un ciclo, ni lo que posee.
        memory.write(memory.reserve(types.POINTER, 1, { isOwned: true }), 0, memory.reserve(types.POINTER, 1, { isShared: true }), "b");
        assert.deepEqual([memory.blocks().length, memory.findCycles().size], [3, 1]);
    }
});

test("el editor señala lo que nunca se comparte, y explica cada función", () => {
    const messages = (...lines) => diagnose(HEADER + lines.join("\n")).map(({ code, message }) => [code, message]);

    assert.deepEqual(messages("a = Nuevo(1)", "b = Compartir(a)", "d = ReferenciaDebil(b)", "escribir ContarReferencias(d), EstaVigente(d)", "e = Compartir(NULO)", "f = Compartir(a.siguiente)"), []);
    assert.deepEqual(messages("x = ReservarCompartido(5)").map(([, message]) => message),
        ["«ReservarCompartido» necesita un tipo en su primer argumento, como en «ReservarCompartido(Entero32, 10)»."]);
    for (const name of ["Compartir", "ContarReferencias", "ReferenciaDebil", "EstaVigente"]) {
        assert.deepEqual(messages("n = 5", `x = ${name}(n)`), [["CLRS_OWNER_EXPECTED", "«n» es un número, y sólo se comparten los bloques de «ReservarCompartido»."]]);
    }
});

test("un programa que sólo tiene bloques compartidos también vigila a sus dueños", () => {
    const code = compile(`${MEM}${main("a = ReservarCompartido(Entero32)", "d = ReferenciaDebil(a)", "n = 1", "p = Prestar(d)")}`);
    const own = code.slice(code.lastIndexOf("// MEMORY"));

    // Una referencia débil no termina nada; el préstamo que sale de ella, sí.
    assert.deepEqual([...own.matchAll(/\.set\("(\w+)"/gu)].map(([, name]) => name), ["a", "p"]);
});
