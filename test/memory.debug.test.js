import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";

import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { CLRSDebugStateStore } from "../extension/debug/CLRSDebugStateStore.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { TestExecutor, TestSessionProcess } from "../src/testing/index.js";
import { runDebugged } from "./support/DebugContrast.js";
import { createMemory } from "./support/MemoryHarness.js";
import { MEM, run } from "./support/MemoryPrograms.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** La memoria en el depurador y en las pruebas de un programa. */

const TST = "incluir \"clrs.lib.tst\"\n";
const STD = "incluir \"clrs.lib.std\"\n";
const NODE = "Nodo\n    clave: Entero32\n    siguiente: Puntero\n";
const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-mem-debug-"));
const compiler = new BreakpointExpressionCompiler();

after(() => rmSync(directory, { recursive: true, force: true }));

const lineOf = (source, text) => source.split("\n").findIndex(line => line.includes(text)) + 1;

/** Lo que se ve al detenerse en la línea con ese texto: cada variable por su ruta, como `n.siguiente`. */
async function inspect(source, text, depth = 3) {
    const events = await runDebugged(directory, source, { breakpoints: [{ id: 1, line: lineOf(source, text) }], commands: ["continue"] });
    const { state } = events.find(({ type }) => type === "stopped");
    const store = new CLRSDebugStateStore().update(state, "/p/programa.clrs", { startLine: 1 });
    const scopes = store.getScopes(store.getStackFrames()[0].id);
    const open = (reference, prefix = "", level = 1) => store.getVariables(reference).flatMap(({ name, value, variablesReference }) => [
        [prefix + name, value],
        ...(variablesReference > 0 && level < depth ? open(variablesReference, `${prefix}${name}.`, level + 1) : [])
    ]);

    return { state, store, scopes, ...Object.fromEntries(scopes.map(({ name, variablesReference }) => [name, Object.fromEntries(open(variablesReference))])) };
}

/** Lo que da cada expresión en un punto de registro de esa línea. */
async function evaluate(source, text, expressions) {
    const breakpoints = expressions.map((expression, id) => {
        const { ok, value, error } = compiler.compileBreakpoint({ logMessage: `{${expression}}` });

        assert.ok(ok, error);
        return { id: id + 1, line: lineOf(source, text), ...value };
    });
    const events = await runDebugged(directory, source, { breakpoints });

    return events.filter(({ type }) => type === "output").map(({ output }) => output.trim());
}

const MANUAL = `${MEM}${NODE}Principal()
    A = Reservar(Entero32, 5)
    A[0] = 7
    A[3] = 9
    p = A + 2
    fin = A + 5
    n = Reservar(Nodo)
    n.clave = 1
    n.siguiente = n
    q = Direccion(n.clave)
    v = Reservar(Nodo, 2)
    v[1].clave = 4
    viejo = Reservar(Logico)
    copia = viejo
    Liberar(viejo)
    antes = Reservar(Real64)
    ahora = Redimensionar(antes, 2)
    L = [n, NULO, 3]
    escribir "aquí"
`;

test("cada puntero dice a qué apunta, y se abre para ver lo que hay ahí", async () => {
    const { store, scopes, "Variables locales": locals } = await inspect(MANUAL, "aquí", 4);

    assert.deepEqual(scopes.map(({ name }) => name), ["Variables locales", "Variables globales", "Memoria"]);
    assert.deepEqual([locals.A, locals["A.0"], locals["A.1"], locals["A.3"]], ["0x1000 → Entero32[5]", "7", "sin valor", "9"]);
    // Desde un puntero se cuenta como en el programa: `p[1]` es el elemento 3 del bloque.
    assert.deepEqual([locals.p, locals["p.1"], locals["p.2"], locals["p.3"]], ["0x1008 → Entero32[5], elemento 2", "9", "sin valor", undefined]);
    assert.deepEqual([locals.fin, locals["fin.0"]], ["0x1014 (justo después de Entero32[5])", undefined]);
    // Un nodo que apunta a sí mismo se abre las veces que haga falta.
    assert.deepEqual([locals.n, locals["n.clave"], locals["n.siguiente"], locals["n.siguiente.siguiente.clave"]],
        ["0x1020 → Nodo", "1", "0x1020 → Nodo", "1"]);
    assert.deepEqual([locals.q, locals["q.0"]], ["0x1020 → campo «clave»", "1"]);
    assert.deepEqual([locals.v, locals["v.1"], locals["v.0.clave"], locals["v.1.clave"]], ["0x1030 → Nodo[2]", "Nodo", "sin valor", "4"]);
    assert.deepEqual([locals["L.0"], locals["L.0.clave"], locals["L.1"]], ["0x1020 → Nodo", "1", "NULO"]);

    // VS Code pregunta por partes: cada bloque conserva su referencia y dice cuántos elementos tiene.
    const read = name => store.getVariables(scopes[0].variablesReference).find(variable => variable.name === name);
    const itself = store.getVariables(read("n").variablesReference)[1];

    assert.deepEqual([read("A").indexedVariables, read("p").indexedVariables, read("n").namedVariables], [5, 3, 2]);
    assert.equal(read("L").variablesReference, read("L").variablesReference);
    assert.equal(itself.variablesReference, read("n").variablesReference);
});

test("un puntero que ya no sirve dice por qué, y no se abre", async () => {
    const { "Variables locales": locals } = await inspect(MANUAL, "aquí");

    // El bloque liberado estaba donde ahora hay otro: no se confunden.
    assert.equal(locals.copia, "0x1050 (liberado en la línea 19)");
    assert.equal(locals.antes, "0x1050 (bloque anterior a «Redimensionar», en la línea 21)");
    assert.equal(locals.ahora, "0x1050 → Real64[2]");
    assert.deepEqual([locals["copia.0"], locals["antes.0"], locals["ahora.0"]], [undefined, undefined, "sin valor"]);
});

test("se ve quién es dueño, qué está prestado y qué puede hacer un método", async () => {
    const source = `${MEM}${NODE}Nodo.Ver()
    retornar este.clave
Guardar(x)
    retornar x.clave
Principal()
    a = ReservarConPropiedad(Nodo)
    a.clave = 3
    a.siguiente = ReservarConPropiedad(Nodo)
    b = Transferir(a)
    r = Prestar(b)
    otro = Prestar(b)
    FinalizarPrestamo(otro)
    c = ReservarCompartido(Nodo)
    c.clave = 5
    c2 = Compartir(c)
    d = ReferenciaDebil(c)
    solo = ReservarCompartido(Nodo)
    debil = ReferenciaDebil(solo)
    Liberar(solo)
    escribir "aquí", r.Ver()
`;
    const [main, method] = await Promise.all([inspect(source, "aquí"), inspect(source, "retornar este.clave")]);
    const locals = main["Variables locales"];

    assert.deepEqual([locals.a, locals.b, locals["b.siguiente"]], ["0x1000 (transferido en la línea 13)", "0x1000 → Nodo (dueño)", "0x1010 → Nodo (dueño)"]);
    assert.deepEqual([locals.r, locals.otro], ["0x1000 → Nodo (préstamo, para leer)", "0x1000 (préstamo terminado en la línea 16)"]);
    assert.deepEqual([locals.c, locals.c2, locals.d], [...Array(2).fill("0x1020 → Nodo (uno de sus 2 dueños)"), "0x1020 → Nodo (referencia débil)"]);
    assert.equal(locals.solo, "0x1030 (dejó de ser dueño en la línea 23)");
    assert.equal(locals.debil, "0x1030 (liberado en la línea 23)");
    assert.deepEqual([method.Parámetros.este, method.Parámetros["este.clave"]], ["0x1000 → Nodo (en uso por el método, para leer)", "3"]);

    assert.deepEqual(Object.entries(main.Memoria).filter(([name]) => !name.includes(".")), [
        ["En uso", "48 bytes"], ["Máximo", "64 bytes"],
        ["0x1000", "Nodo, reservado en la línea 10, con dueño, prestado para leer"],
        ["0x1010", "Nodo, reservado en la línea 12, con dueño"],
        ["0x1020", "Nodo, reservado en la línea 17, con 2 dueños"]
    ]);
    assert.equal(main.Memoria["0x1020.clave"], "5");
});

test("un programa sin la biblioteca no tiene el apartado de la memoria", async () => {
    const { state, scopes } = await inspect("x = 1\nescribir \"aquí\"\n", "aquí");

    assert.deepEqual(scopes.map(({ name }) => name), ["Variables globales"]);
    assert.equal("memory" in state, false);
});

test("con mucha memoria llega sólo una parte, y se dice cuánta falta", async () => {
    const source = `${MEM}${NODE}Principal()
    grande = Reservar(Entero32, 5000)
    lejos = grande + 4990
    lista = NULO
    para i = 1 hasta 3000
        nodo = Reservar(Nodo)
        nodo.clave = i
        nodo.siguiente = lista
        lista = nodo
    escribir "aquí"
`;
    const { state, store, scopes, "Variables locales": locals, Memoria: memory } = await inspect(source, "aquí", 1);
    const open = variable => store.getVariables(variable.variablesReference);
    const [big, far, list] = store.getVariables(scopes[0].variablesReference);

    assert.deepEqual([locals.grande, open(big).length, open(big).at(-1).value], ["0x1000 → Entero32[5000]", 101, "4900 elementos más"]);
    assert.equal(open(far).length, 10);
    // La lista se abre nodo a nodo, aunque tenga más de los que se ven a la vez.
    let node = list;

    for (let key = 3000; key > 2500; key -= 1) {
        const [first, next] = open(node);

        assert.equal(first.value, String(key));
        node = next;
    }
    assert.deepEqual([memory["…"], Object.keys(memory).length], ["2901 bloques anteriores", 103]);
    // Se ven los últimos que se reservaron.
    assert.equal(locals.lista.split(" ")[0], Object.keys(memory).at(-1));
    assert.ok(JSON.stringify(state).length < 300_000, `${JSON.stringify(state).length} bytes en una parada`);
});

test("una condición lee punteros y campos como el programa", async () => {
    const expressions = [
        "*p", "*(A + 2) + 1", "p == igual", "p != igual", "p - A", "p > A", "A >= p", "p == NULO", "p + 1 > p", "v[1].clave", "v[1].datos[2]",
        "v[1].siguiente == v", "(*q).clave", "(*(v + 1)).clave", "(*q).datos[0]", "F[0][1].clave", "F[0]", "MemoriaEnUso()", "PicoMemoria()", "ContarReferencias(c)",
        "EstaVigente(debil)", "Tamano(A)", "CompararMemoria(p, igual, 1)", "BuscarEnMemoria(A, 7, 1) == A", "3 < 4 y 2 - 1 == 1"
    ];
    const source = lines => `${MEM}Nodo
    clave: Entero32
    siguiente: Puntero
    datos: Puntero
Principal()
    A = Reservar(Entero32, 5)
    A[0] = 7
    A[2] = 8
    p = A + 2
    igual = A + 2
    v = Reservar(Nodo, 2)
    v[1].clave = 5
    v[1].datos = A
    v[1].siguiente = v
    F = [v, NULO]
    q = Reservar(Puntero)
    *q = v + 1
    c = ReservarCompartido(Nodo)
    debil = ReferenciaDebil(c)
    a = ReservarConPropiedad(Nodo)
    b = Transferir(a)
${lines.map(line => `    ${line}\n`).join("")}`;
    const program = run(source(expressions.map(expression => `escribir ${expression}`)));

    assert.deepEqual(await evaluate(source(["escribir \"aquí\""]), "aquí", expressions), (await program).output);

    const errors = await evaluate(source(["escribir \"aquí\""]), "aquí", ["v[0].clave", "v.nada", "b.siguiente.clave", "a.clave", "p[9]", "p * 2"]);

    assert.match(errors[0], /«v\[0\]\.clave» no tiene ningún valor todavía/u);
    assert.match(errors[1], /no tiene el campo «nada»/u);
    assert.match(errors[2], /«b\.siguiente» no tiene ningún valor/u);
    assert.match(errors[3], /«a» ya no tiene su bloque: se transfirió/u);
    assert.match(errors[4], /«p\[9\]» está fuera del bloque/u);
    assert.match(errors[5], /Un puntero sólo se puede avanzar/u);
});

test("una condición no cambia la memoria ni llama a un método", () => {
    const explain = condition => compiler.compileBreakpoint({ condition }).error;

    assert.match(explain("n.Ver() > 1"), /«Ver», porque es un método de tu programa/u);
    for (const name of ["Reservar(Entero32)", "Liberar(p)", "Prestar(p)", "Transferir(p)", "Compartir(p)"]) {
        assert.match(explain(`${name} == NULO`), /sin efectos secundarios/u);
    }
});

test("AfirmarIgual compara a dónde apuntan los punteros, y explica en qué se distinguen", async () => {
    const outcome = async (...lines) => {
        const { errors } = await run(`${MEM}${TST}${NODE}Principal()\n${lines.map(line => `    ${line}\n`).join("")}`);

        return errors.join("\n");
    };
    const RESERVE = ["p = Reservar(Entero32, 4)", "q = Reservar(Entero32, 4)"];
    const FREE = ["Liberar(p)", "Liberar(q)"];
    const [equal, blocks, places, nested, owners, kinds] = await Promise.all([
        outcome(...RESERVE, "AfirmarIgual(p + 1, Direccion(p[1]))", "AfirmarIgual([p, NULO], [p + 0, NULO])", "AfirmarDistinto(p, p + 1)",
            "AfirmarDistinto(p, q)", "AfirmarContiene(p + 2, [NULO, Direccion(p[2])])", ...FREE),
        outcome(...RESERVE, "AfirmarIgual(p, q + 1)"),
        outcome(...RESERVE, "AfirmarIgual(p, p + 1)"),
        outcome(...RESERVE, "AfirmarIgual([1, p], [1, q])"),
        outcome("a = ReservarConPropiedad(Nodo)", "b = ReservarCompartido(Nodo)", "AfirmarIgual(a, a)", "AfirmarIgual(a, b)"),
        outcome(...RESERVE, "AfirmarIgual(3, p)")
    ]);

    assert.equal(equal, "");
    assert.match(blocks, /Se esperaba {2}0x1000 → Entero32\[4\]\n\s+Se obtuvo {4}0x1014 → Entero32\[4\], elemento 1\n/u);
    assert.match(blocks, /El esperado se reservó en la línea 7 y el obtenido, en la línea 8\. .*«CompararMemoria» compara lo que contienen\./u);
    assert.match(places, /Son dos sitios distintos del mismo bloque\./u);
    assert.match(nested, /Se esperaba {2}\[1, 0x1000\]\n[^]*posición 1, se esperaba 0x1000 → Entero32\[4\] y se obtuvo 0x1010 → Entero32\[4\]\./u);
    assert.match(owners, /0x1000 → Nodo \(dueño\)\n[^]*0x1010 → Nodo \(dueño\)\n/u);
    assert.match(kinds, /Son de tipos distintos: se esperaba un número y se obtuvo un puntero\./u);
});

test("lo que deja a medias un error que atrapa AfirmarError se libera, y lo demás se conserva", async () => {
    const HELPERS = `G = ReservarConPropiedad(Nodo)
G.clave = 1
C = ReservarCompartido(Nodo)
Crear(n)
    x = ReservarConPropiedad(Nodo)
    x.clave = n
    retornar x
Usar(a, b)
    retornar 1
Nodo.Mal()
    retornar Usar(este, LanzarError("x"))
`;
    const cases = [
        // Un bloque recién creado que nadie llegó a guardar.
        ["Usar(Crear(1), LanzarError(\"x\"))", ["AfirmarError(Falla, [])", "escribir MemoriaEnUso()"], "32"],
        ["Usar(Prestar(G), LanzarError(\"x\"))", ["AfirmarError(Falla, [])", "G.clave = 5", "escribir G.clave"], "5"],
        ["Usar(PrestarMutable(G), LanzarError(\"x\"))", ["AfirmarError(Falla, [])", "escribir G.clave"], "1"],
        ["Usar(Compartir(C), LanzarError(\"x\"))", ["AfirmarError(Falla, [])", "escribir ContarReferencias(C)"], "1"],
        ["Usar(Transferir(G), LanzarError(\"x\"))", ["AfirmarError(Falla, [])", "escribir MemoriaEnUso()"], "16"],
        ["G.Mal()", ["AfirmarError(Falla, [])", "H = Transferir(G)", "escribir H.clave"], "1"],
        // Lo que ya tenía quien llama, también a mitad de otra instrucción.
        ["Usar(Crear(2), LanzarError(\"x\"))", ["x = Crear(4)", "p = Prestar(x)", "c = Compartir(C)", "AfirmarError(Falla, [])",
            "escribir p.clave, x.clave, ContarReferencias(C), MemoriaEnUso()"], "4 4 2 48"],
        ["LanzarError(\"x\")", ["escribir Leer(Crear(8), AfirmarError(Falla, [])), MemoriaEnUso()"], "8 32"]
    ];
    const outcomes = await Promise.all(cases.map(([failing, lines]) => run(`${MEM}${TST}${STD}${NODE}${HELPERS}Leer(a, mensaje)
    retornar a.clave
Falla()
    retornar ${failing}
Principal()
${lines.map(line => `    ${line}\n`).join("")}`)));

    outcomes.forEach(({ output, errors }, index) => {
        assert.deepEqual([errors, output.at(-1)], [[], cases[index][2]], cases[index].flat().join("\n"));
    });

    // La memoria manual sigue siendo de quien la reservó, como en C.
    const { errors } = await run(`${MEM}${TST}${STD}Usar(a, b)\n    retornar 1\nFalla()\n    retornar Usar(Reservar(Entero32), LanzarError("x"))\n` +
        "Principal()\n    AfirmarError(Falla, [])\n");

    assert.match(errors.join("\n"), /Quedó memoria sin liberar: 1 bloque, 4 bytes/u);
});

test("cada caso de una prueba empieza con la memoria vacía, también si el anterior falló a medias", async () => {
    const source = `${MEM}${TST}${NODE}G = ReservarConPropiedad(Nodo)
CasosMedir()
    retornar [["uno", 1], ["dos", 2], ["tres", 3]]
ProbarMedir(caso, n)
    AfirmarIgual([16, 16], [MemoriaEnUso(), PicoMemoria()])
    p = Reservar(Entero32, 100)
    escribir p
    r = Prestar(G)
    AfirmarIgual(0, n % 2)
ProbarOtra()
    AfirmarIgual(16, PicoMemoria())
    G.clave = 1
`;
    const service = new CompilationService();
    const { ast, sources, semanticModel } = service.prepareSource(source, "/p/memoria.prueba.clrs");
    const program = { ast, rootAST: ast, sources, semanticModel, sourceCode: source, sourcePath: "/p/memoria.prueba.clrs" };
    const { results } = await new TestExecutor({ generator: service.generator, sessionProcess: new TestSessionProcess({}) }).execute({ program });

    assert.deepEqual(results.map(({ name, status, output }) => [name, status, output]), [
        ["ProbarMedir", "failed", "0x1010"], ["ProbarMedir", "passed", "0x1010"], ["ProbarMedir", "failed", "0x1010"], ["ProbarOtra", "passed", ""]
    ]);
});

test("al terminar lo que nadie guarda, cada bloque queda con los dueños que se ven", () => {
    for (let seed = 1; seed <= 60; seed += 1) {
        const random = createRandom(seed);
        const { memory, types, owners } = createMemory({ canRecover: true });
        let scope = owners.openOwners();
        const mine = scope;
        const held = [];
        const loose = [];
        const newest = list => list[list.length - 1 - Math.floor(random() * Math.min(3, list.length))];
        const act = () => {
            const isHeld = random() < 0.5;
            const owned = held.filter(value => memory.isOwner(value));
            const value = owned.length === 0 || random() < 0.4
                ? memory.reserve(types.POINTER, 2, { isOwned: true, isShared: random() < 0.6 })
                : memory.isShared(newest(owned)) && random() < 0.6 ? memory.share(newest(owned.filter(memory.isShared)))
                    : memory.lend(newest(owned), false, 1);

            // Algunos bloques se guardan dentro de otro que nadie ha prestado.
            if (memory.isOwner(value) && random() < 0.3) {
                const free = [...held, ...loose].filter(target => memory.isOwner(target) && target !== value && memory.canLend(target));

                if (free.length > 0) { memory.write(pick(random, free), random() < 0.5 ? 0 : 1, value, "p"); return; }
            }
            // Lo guarda una variable, o la instrucción que no ha terminado.
            (isHeld ? held : loose).push(!isHeld ? value : random() < 0.3 ? scope.keep(value) : scope.set(`v${held.length}`, value));
        };

        for (let count = 0; count < 12; count += 1) { act(); }

        const before = { held: [...held], loose: [...loose] };
        const restore = owners.protect();

        // Otra respuesta de un programa gráfico, que sigue en marcha.
        scope = owners.openOwners();

        const kept = [...before.held, ...before.loose].map(value => [value, memory.isBorrowed(value) ? value.loan.end : value.block.release]);

        loose.length = 0;
        for (let count = 0; count < 12; count += 1) { act(); }
        restore();

        for (const [value, state] of kept) {
            assert.equal(memory.isBorrowed(value) ? value.loan.end : value.block.release, state, `semilla ${seed}: se conserva lo de antes`);
        }
        for (const value of held.slice(before.held.length)) {
            assert.equal(memory.isBorrowed(value) ? value.loan.end : value.block.release, null, `semilla ${seed}: se conserva lo de la otra respuesta`);
        }
        for (const value of loose.filter(memory.isBorrowed)) { assert.notEqual(value.loan.end, null, `semilla ${seed}: termina el préstamo`); }

        // Sin nada suelto, cerrar lo que queda deja la memoria vacía.
        for (const value of before.loose) { if (memory.isOwner(value)) { memory.drop(value); } else { memory.endLoan(value); } }
        scope.abandon(null);
        mine.abandon(null);
        assert.equal(memory.blocks().filter(block => !memory.findCycles().has(block)).length, 0, `semilla ${seed}: no queda nada`);
    }
});
