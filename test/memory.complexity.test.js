import assert from "node:assert/strict";
import test from "node:test";

import { analyzeReferences } from "../src/complex/control-flow/ReferenceAnalysis.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { describeMemory } from "../src/complex/memory/MemoryProgram.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { createSemanticModel } from "../src/semantic/createSemanticModel.js";
import { MemoryFunctionName } from "../src/standard-library/LibraryNames.js";
import { walkAST } from "../src/ast/visitors/walkAST.js";
import { analyzeSource, withoutCodes } from "./support/ComplexityConclusions.js";
import { main } from "./support/MemoryPrograms.js";
import { parseSource } from "./support/ProgramReader.js";

/**
 * El costo de los programas con `clrs.lib.mem`: lo que se afirma, lo que no y por qué. Que lo afirmado se cumpla al
 * ejecutar se comprueba en `memory.extremes.test.js`.
 */

const HEADER = `incluir "clrs.lib.mem"
incluir "clrs.lib.std"
Nodo
    clave: Entero32
    siguiente: Puntero
Lista
    cabeza: Puntero
    cantidad: Entero32
Vector
    cantidad: Entero32
    datos: Puntero
Pila
    vector: Puntero
    tope: Entero32
`;

/** Lo que concluye de cada función: el mejor caso y el peor, o uno si coinciden. */
const conclusions = source => Object.fromEntries(Object.entries(analyzeSource(HEADER + source))
    .map(([name, { text }]) => [name, withoutCodes(text)]));

const analyze = source => {
    const { ast } = parseSource(source);

    return new CostAnalysisVisitor().costAnalysis(ast, { semanticModel: createSemanticModel(ast) });
};

/** Los motivos por los que no se conoce el costo de una función. */
const reasonsOf = (source, name) => complexityReportBuilder.build(analyze(HEADER + source)).functions
    .find(item => item.name === name).worst.reasons.map(({ code, message, location }) => [code, message, location?.startLine ?? null]);

/** @param {ReadonlyArray<[string, string]>} cases cada uno, el cuerpo de `F` con sus parámetros y lo que se concluye */
function expectConclusions(cases, functions = "") {
    for (const [source, expected] of cases) {
        assert.equal(conclusions(`${functions}${source}`).F, expected, source);
    }
}

// La biblioteca ----------------------------------------------------------------------------------------------

test("cada función de la biblioteca cuesta según su contrato", () => {
    const calls = {
        "Reservar(Entero32, n)": "Θ(1)", "ReservarAlineado(Entero32, n, 64)": "Θ(1)", "ReservarConPropiedad(Entero32, n)": "Θ(1)",
        "ReservarCompartido(Entero32, n)": "Θ(1)", "ReservarEnCero(Entero32, n)": "Θ(n)", "ReservarEnCero(Entero32)": "Θ(1)",
        "Liberar(p)": "Θ(1)", "Direccion(p[0])": "Θ(1)", "Tamano(p)": "Θ(1)", "Alineacion(Nodo)": "Θ(1)", "Desplazamiento(Nodo.clave)": "Θ(1)",
        // Si el bloque crece donde está, no hay que copiar nada.
        "Redimensionar(p, n)": "O(n)", "Redimensionar(p, 10)": "Θ(1)",
        "CopiarMemoria(p, q, n)": "Θ(n)", "MoverMemoria(p, q, 2 * n)": "Θ(n)", "RellenarMemoria(p, 0, n * n)": "Θ(n^2)",
        "CompararMemoria(p, q, n)": "O(n) │ Θ(n)", "BuscarEnMemoria(p, x, n)": "Θ(1) │ Θ(n)",
        "Transferir(p)": "Θ(1)", "Prestar(p)": "Θ(1)", "PrestarMutable(p)": "Θ(1)", "FinalizarPrestamo(p)": "Θ(1)",
        "Compartir(p)": "Θ(1)", "ContarReferencias(p)": "Θ(1)", "ReferenciaDebil(p)": "Θ(1)", "EstaVigente(p)": "Θ(1)",
        "MemoriaEnUso()": "Θ(1)", "PicoMemoria()": "Θ(1)", "Clonar(p)": "Θ(Tamano(p))"
    };

    assert.deepEqual(Object.values(MemoryFunctionName).filter(name => !Object.keys(calls).some(call => call.startsWith(`${name}(`))), []);
    for (const [call, expected] of Object.entries(calls)) {
        assert.equal(conclusions(`F(p, q, n, x)\n    r = ${call}\n`).F, expected, call);
    }
});

test("lo que cuesta una función de la biblioteca depende de lo que valen sus argumentos", () => {
    expectConclusions([
        ["F(p, n)\n    para i = 1 hasta n\n        RellenarMemoria(p, 0, i)", "Θ(n^2)"],
        ["F(n)\n    m = 2 * n\n    ReservarEnCero(Entero32, m + 1)", "Θ(n)"],
        ["F(p, n, m)\n    CopiarMemoria(p, p, n)\n    RellenarMemoria(p, 0, m)", "Θ(n + m)"],
        // Un bloque recién reservado mide lo que se pidió.
        ["F(n)\n    a = ReservarConPropiedad(Entero32, n)\n    para i = 1 hasta n\n        b = Clonar(a)", "Θ(n^2)"],
        ["F()\n    a = ReservarConPropiedad(Nodo)\n    b = Clonar(a)", "Θ(1)"],
        ["F(v)\n    b = Clonar(v.datos)", "Θ(Tamano(v.datos))"],
        // Lo que mide un bloque y lo que miden los que hay en sus posiciones son datos distintos.
        ["Duplicar(p)\n    b = Clonar(p)\nF(r, n)\n    si n > 5\n        Duplicar(r)\n    sino\n        Duplicar(r[0])", "O(Tamano(r)) │ ?"],
        // Lo que no se conoce no se supone.
        ["F(p)\n    n = p[0]\n    RellenarMemoria(p, 0, n)", "?"]
    ]);
});

// Punteros y campos ---------------------------------------------------------------------------------------------

test("leer y escribir con un puntero no cuesta más que hacerlo en un arreglo", () => {
    expectConclusions([
        ["F(p, x)\n    *p = x.clave\n    x.clave = p[1] + *(p + 1)\n    leer x.clave, *p", "Θ(1)"],
        ["F(L, clave)\n    x = Reservar(Nodo)\n    x.clave = clave\n    x.siguiente = L.cabeza\n    L.cabeza = x", "Θ(1)"],
        ["F(datos, n)\n    s = 0\n    para p = datos hasta datos + n - 1\n        s = s + *p\n    retornar s", "Θ(n)"],
        ["F(datos, n)\n    p = datos\n    fin = datos + n\n    mientras p < fin\n        *p = 0\n        p = p + 1", "Θ(n)"],
        ["F(datos, n, x)\n    para i = 0 hasta n - 1\n        si datos[i] == x\n            retornar i\n    retornar -1", "Θ(1) │ Θ(n)"],
        ["F(f, c)\n    M = Reservar(Puntero, f)\n    para i = 0 hasta f - 1\n        M[i] = ReservarEnCero(Entero32, c)\n    retornar M", "Θ(c f)"]
    ]);
    // La fórmula tampoco cuenta nada aparte.
    assert.equal(complexityReportBuilder.build(analyze(`${HEADER}F(x, p)\n    x.clave = *p + 1\n    escribir x.clave\n`)).functions[0].worst.original.text, "TF(x, p) = c + c");
});

test("un campo que nadie cambia es una medida, como un parámetro", () => {
    expectConclusions([
        ["F(v)\n    para i = 0 hasta v.cantidad - 1\n        v.datos[i] = 0", "Θ(v.cantidad)"],
        ["F(v, x)\n    para i = 0 hasta v.cantidad - 1\n        si v.datos[i] == x\n            retornar i\n    retornar -1", "Θ(1) │ Θ(v.cantidad)"],
        ["F(v, w)\n    para i = 1 hasta v.cantidad\n        para j = 1 hasta w.cantidad\n            escribir i", "Θ(v.cantidad w.cantidad)"],
        ["F(s)\n    para i = 1 hasta s.vector.cantidad\n        escribir i", "Θ(s.vector.cantidad)"],
        // También si sólo lo cambia ella, siempre con ese nombre.
        ["F(v)\n    mientras v.cantidad > 0\n        v.cantidad = v.cantidad - 1", "Θ(v.cantidad)"],
        ["F(n)\n    v = Reservar(Vector)\n    v.cantidad = n\n    para i = 1 hasta v.cantidad\n        escribir i", "Θ(n)"],
        // Un arreglo de estructuras es un arreglo por cada campo.
        ["F(nodos, n, x)\n    para i = 0 hasta n - 1\n        si nodos[i].clave == x\n            retornar i\n    retornar -1", "Θ(1) │ Θ(n)"]
    ]);
    // Llega a las funciones que la necesitan, también si se presta.
    assert.deepEqual(conclusions(`Contar(v)
    para i = 1 hasta v.cantidad
        escribir i
Usa(s)
    Contar(s.vector)
Presta(v)
    Contar(Prestar(v))
`), { Contar: "Θ(v.cantidad)", Usa: "Θ(s.vector.cantidad)", Presta: "Θ(v.cantidad)" });
    // Lo que no influye en el costo no aparece en la fórmula.
    assert.deepEqual(complexityReportBuilder.build(analyze(`${HEADER}F(x, v)\n    x.clave = x.clave + v.cantidad\n    retornar x.clave\n`)).functions[0].signature, "F(x, v)");
});

test("rellenar un bloque recién reservado no cambia los que ya había", () => {
    const helpers = `Crear(n)
    r = Reservar(Vector)
    r.cantidad = n
    r.datos = ReservarEnCero(Entero32, n)
    retornar r
Quiza(w, k)
    r = Reservar(Vector)
    si k > 1
        r = w
    r.cantidad = k
Ambos(w, k)
    r = Reservar(Vector)
    r.cantidad = k
    w.cantidad = k
`;
    const count = "para i = 1 hasta v.cantidad\n        escribir i";

    expectConclusions([
        [`F(v)\n    w = Crear(5)\n    ${count}`, "Θ(v.cantidad)"],
        [`F(v)\n    w = Reservar(Vector)\n    w.cantidad = 1\n    ${count}`, "Θ(v.cantidad)"],
        ["F(n)\n    v = Reservar(Vector)\n    w = Reservar(Vector)\n    v.cantidad = n\n    w.cantidad = 1\n    para i = 1 hasta v.cantidad\n        escribir i", "Θ(n)"],
        // El producto de dos matrices, con otra para el resultado.
        ["F(a, b)\n    c = Crear(a.cantidad)\n    para i = 1 hasta a.cantidad\n        para j = 1 hasta b.cantidad\n            c.datos[i - 1] = c.datos[i - 1] + j\n    retornar c",
            "Θ(a.cantidad b.cantidad)"],
        // También lleva al que ya había, o lo cambia además.
        [`F(v)\n    Quiza(v, 1)\n    ${count}`, "?"], [`F(v)\n    Ambos(v, 1)\n    ${count}`, "?"],
        [`F(v, k)\n    w = Reservar(Vector)\n    si k > 1\n        w = v\n    w.cantidad = 1\n    ${count}`, "?"],
        // Con otro nombre se llega al mismo bloque nuevo.
        ["F(n)\n    w = Reservar(Vector)\n    v = w\n    v.cantidad = 1\n    w.cantidad = n\n    para i = 1 hasta v.cantidad\n        escribir i", "?"],
        ["F(v, n)\n    w = Reservar(Vector)\n    v.datos = w\n    v.datos.cantidad = 1\n    w.cantidad = n\n    para i = 1 hasta v.datos.cantidad\n        escribir i", "?"]
    ], helpers);
});

test("de lo que se puede cambiar por otro camino no se afirma nada", () => {
    const helpers = `Cambiar(w, k)
    w.cantidad = k
Indirecto(w, k)
    Cambiar(w, k)
Elegir(s, t, k)
    si k > 1
        retornar s
    retornar t
`;
    const count = (...lines) => [`F(v, u, n)\n${lines.map(line => `    ${line}`).join("\n")}\n    para i = 1 hasta v.cantidad\n        para j = 1 hasta n\n            escribir j`, "?"];

    expectConclusions([
        count("w = v", "w.cantidad = 1"),
        count("Cambiar(v, 1)"), count("Indirecto(v, 1)"), count("Cambiar(u, 1)"),
        count("a = Direccion(v.cantidad)", "*a = 1"),
        count("CopiarMemoria(v, u, 1)"),
        count("v = u"),
        ["F(s, u, n)\n    s.vector = u\n    para i = 1 hasta s.vector.cantidad\n        escribir i", "?"],
        // La estructura es otra en cada vuelta.
        ["F(v, u)\n    para k = 1 hasta 2\n        w = Elegir(v, u, k)\n        para i = 1 hasta w.cantidad\n            escribir i", "?"]
    ], helpers);
});

test("escribir por un camino cambia lo que se lee por otro", () => {
    const helpers = `G = Reservar(Vector)
Poner(p, n, k)
    para i = 0 hasta n - 1
        p[i] = k
PonerEn(v, n, k)
    para i = 0 hasta n - 1
        v.datos[i] = k
PonerGlobal(n, k)
    para i = 0 hasta n - 1
        G.datos[i] = k
Mismo(p)
    retornar p
`;
    // Ya no está el valor que se busca: el mejor caso tampoco termina antes.
    const search = "para i = 1 hasta n\n        para j = 0 hasta n - 1\n            si d[j] == x\n                retornar i";
    // Con `x + 1`, que podría ser otro puntero, no se afirmaría nada de ningún bloque.
    const other = "x * 1 + 1";
    const eachOne = name => ["para k = 0 hasta n - 1", `    ${name}[k] = ${other}`];
    const writes = [
        ["q = d", `Poner(q, n, ${other})`], ["q = d + 0", `Poner(q, n, ${other})`], ["q = Direccion(d[0])", `RellenarMemoria(q, ${other}, n)`],
        ["q = Mismo(d)", `RellenarMemoria(q, ${other}, n)`], ["para p = d hasta d + n - 1", `    *p = ${other}`],
        ["v.datos = d", `PonerEn(v, n, ${other})`], ["v.datos = d", "q = v.datos", `Poner(q, n, ${other})`],
        ["e = Reservar(Entero32, n)", `Poner(e, n, ${other})`, "CopiarMemoria(d, e, n)"], ["q = BuscarEnMemoria(d, x, n)", `Poner(q, n, ${other})`],
        ["e = d", "q = Direccion(e[0])", ...eachOne("q")], ["w = v", "w.datos = d", "q = v.datos", ...eachOne("q")],
        // La función no recibe el bloque: lo cambia a través de una variable global.
        ["G.datos = d", `PonerGlobal(n, ${other})`]
    ];

    expectConclusions([
        [`F(v, d, n, x)\n    ${search}`, "Θ(1) │ Θ(n^2)"],
        ...writes.map(lines => [`F(v, d, n, x)\n${lines.map(line => `    ${line}`).join("\n")}\n    ${search}`, "O(n^2)"])
    ], helpers);

    // También en un archivo que sólo incluye la biblioteca: lo que recibe puede ser un puntero.
    assert.equal(withoutCodes(analyzeSource(`incluir "clrs.lib.mem"
F(p[], n, x)
    q = p + 1
    para i = 0 hasta n - 2
        q[i] = ${other}
    para i = 1 hasta n
        para j = 1 hasta n - 1
            si p[j] == x
                retornar i
`).F.text), "O(n^2)");
});

test("al copiar un arreglo, los punteros que contiene siguen llevando a los mismos bloques", () => {
    const program = describeMemory(parseSource(`${HEADER}F(d, M[], n)
    e = Reservar(Entero32, 3)
    T = Copiar([e, d])
    a = T[0]
    b = T[1]
    N = Copiar(M)
    fila = M[0]
    copia = N[0]
    X = Copiar([2 * n])
    retornar d[0] + fila[0]
`).ast);
    const { statements } = program.statements.find(({ identifier }) => identifier?.name === "F").body;
    const relation = (left, right) => analyzeReferences(program).relation(statements.at(-1), left, right);

    assert.deepEqual([relation("a", "e"), relation("b", "d"), relation("copia", "fila")], ["may", "may", "may"]);
    assert.deepEqual([relation("T", "M"), relation("N", "M"), relation("X", "T")], ["none", "none", "none"]);
    // De un arreglo de punteros se copian los punteros, y no lo que hay en los bloques.
    expectConclusions([
        ["F(n)\n    a = ReservarEnCero(Entero32, n)\n    b = Copiar([a, a, a])", "Θ(n)"],
        ["F(n)\n    a = ReservarEnCero(Entero32, n)\n    t = [a]\n    para i = 1 hasta n\n        b = Copiar(t)", "Θ(n)"],
        ["Crear(n)\n    retornar Reservar(Entero32, n)\nF(n)\n    a = Crear(n)\n    b = Copiar([a, a])", "Θ(1)"]
    ]);
});

test("un dato que no se conoce no impide conocer lo que no depende de él", () => {
    const helpers = "Contar(n)\n    para i = 1 hasta n\n        escribir i\n";

    expectConclusions([
        // Escribir en un bloque no cambia cuánto mide otro, ni ningún número.
        ["F(v, n)\n    v.datos[0] = 1\n    Contar(n)\n    v.datos[1] = 2\n    Contar(n)", "Θ(n)"],
        ["F(p, n)\n    *p = n\n    Contar(n)\n    *p = 2 * n\n    Contar(n)", "Θ(n)"],
        ["F(A[], p)\n    *p = 1\n    Contar(Longitud(A))", "Θ(n)"],
        // De un arreglo importa cuánto mide, y no lo que contiene.
        ["Recorrer(A[])\n    Contar(Longitud(A))\nF(x)\n    Recorrer([x.clave, *x.siguiente])\n    B = [x.clave]\n    Recorrer(B)", "Θ(1)"]
    ], helpers);
});

test("los campos de las posiciones de un bloque cambian si cambian los punteros", () => {
    const helpers = `Poner(P, k, m)
    para i = 0 hasta m - 1
        P[i] = k
Gastar(t, m)
    para i = 1 hasta Minimo(t.cantidad, m)
        escribir i
`;
    const search = ["para i = 1 hasta n", "    para j = 0 hasta n - 1", "        si M[j].cantidad == x", "            retornar i"];
    const from = lines => `F(M, s, w, n, x)\n${[...lines, ...search].map(line => `    ${line}`).join("\n")}`;

    expectConclusions([
        [from([]), "Θ(1) │ Θ(n^2)"], [from(["w.clave = 3"]), "Θ(1) │ Θ(n^2)"],
        // Todas llevan a `w`, que quizá no tiene lo que se busca.
        ...[
            ["para i = 0 hasta n - 1", "    M[i] = w"], ["q = M", "para i = 0 hasta n - 1", "    q[i] = w"], ["Poner(M, w, n)"], ["q = M", "Poner(q, w, n)"],
            ["RellenarMemoria(M, w, n)"], ["q = M", "RellenarMemoria(q, w, n)"],
            ["CopiarMemoria(M, s.datos, n)"], ["s.datos = M", "Poner(s.datos, w, n)"], ["para p = M hasta M + n - 1", "    *p = w"]
        ].map(lines => [from(lines), "O(n^2)"]),
        // En un arreglo, además, cambian de sitio. `m` es su longitud.
        [`F(A[], w, n, x)
    si w.cantidad != x
        Insertar(A, 0, w)
        para i = 1 hasta n
            si A[0].cantidad == x
                retornar i
    sino
        para i = 1 hasta n
            escribir i`, "O(n) │ Θ(n + m)"],
        // Un bloque de estructuras no guarda punteros, así que no pueden cambiar.
        ["F(n, s, w)\n    M = Reservar(Vector, n)\n    s.datos[0] = w\n    Gastar(M, n)", "O(n)"],
        // Cada elemento tiene su cantidad, y no hay una de todo el bloque.
        ["F(M, n)\n    Gastar(M[0], n)", "O(n)"], ["F(M, n)\n    para i = 0 hasta n - 1\n        Gastar(M[i], n)", "O(n^2)"],
        // La del primero y la de la posición 0 son la misma, y no dos datos que puedan valer cosas distintas.
        ["F(r)\n    si r[0].cantidad == 0\n        para i = 1 hasta r.cantidad\n            escribir i", "Θ(1) │ ?"],
        ["F(r)\n    para i = 1 hasta r.cantidad\n        escribir i", "Θ(r.cantidad)"]
    ], helpers);

    // En la fórmula se distinguen.
    assert.deepEqual(complexityReportBuilder.build(analyze(`${HEADER}F(r, n, x)
    para i = 0 hasta n - 1
        si r[i].cantidad == x
            retornar i
    retornar r.cantidad
`)).functions[0].signature, "F(r, n, x, r[].cantidad)");
});

test("lo que hay en una rama «sino si» se entiende como lo demás", () => {
    expectConclusions([
        ["F(v, w, k)\n    si k == 1\n        escribir 1\n    sino si v.cantidad > 3\n        v.datos[0] = *w\n    sino\n        escribir v.datos[0]", "Θ(1)"],
        ["Vector.Contar()\n    para i = 1 hasta este.cantidad\n        escribir i\nF(v, k)\n    si k == 1\n        v.Contar()\n    sino si k == 2\n        v.Contar()\n    sino\n        v.Contar()", "Θ(v.cantidad)"],
        ["F(v, u, n)\n    si n > 5\n        escribir 1\n    sino si n > 3\n        w = v\n        w.cantidad = 1\n    para i = 1 hasta v.cantidad\n        escribir i", "?"]
    ]);
});

// Métodos -----------------------------------------------------------------------------------------------------------

test("un método cuesta como una función que recibe también la estructura", () => {
    assert.deepEqual(conclusions(`Vector.Vaciar()
    para i = 0 hasta este.cantidad - 1
        este.datos[i] = 0
Vector.Buscar(x)
    para i = 0 hasta este.cantidad - 1
        si este.datos[i] == x
            retornar i
    retornar -1
Pila.Buscar(x)
    retornar este.vector.Buscar(x)
Crear(n)
    s = Reservar(Pila)
    s.vector = Reservar(Vector)
    s.vector.cantidad = n
    s.vector.Vaciar()
    retornar s
Dos(v)
    v.Vaciar()
    v.Vaciar()
`), {
        "Vector.Vaciar": "Θ(este.cantidad)", "Vector.Buscar": "Θ(1) │ Θ(este.cantidad)",
        // Se sabe que \`vector\` es un Vector, así que no es una recursión.
        "Pila.Buscar": "Θ(1) │ Θ(este.vector.cantidad)", Crear: "Θ(n)", Dos: "Θ(v.cantidad)"
    });
});

test("si varios métodos se llaman igual, cuentan todos los que se pueden elegir", () => {
    const methods = `Vector.Trabajar(m)
    para i = 1 hasta este.cantidad
        escribir i
Pila.Trabajar(m)
    para i = 1 hasta m
        para j = 1 hasta m
            escribir j
Nodo.Trabajar(m)
    escribir m
Pila.Otro(m)
    para i = 1 hasta m
        escribir i
Nodo.Otro(m)
    escribir m
Vector.Igual(m)
    para i = 1 hasta m
        escribir i
Pila.Igual(m)
    para i = 1 hasta 2 * m
        escribir i
`;

    expectConclusions([
        ["F(p, n)\n    p.Trabajar(n)", "O(n^2 + p.cantidad)"],
        ["F(p, n)\n    p.Igual(n)", "Θ(n)"],
        // El programa dice a qué estructura lleva.
        ["F(n)\n    p = Reservar(Pila)\n    p.Trabajar(n)", "Θ(n^2)"],
        ["F(n)\n    p = Reservar(Nodo, n)\n    p[1].Trabajar(n)", "Θ(1)"],
        ["F(n, k)\n    p = Reservar(Pila)\n    si k > 0\n        p = Reservar(Nodo)\n    p.Trabajar(n)", "O(n^2)"],
        // También si pasa por un bloque o por un arreglo de punteros. No se distingue de cuál sale cada uno.
        ...["RellenarMemoria(t, Reservar(Pila), 2)", "t[0] = Reservar(Pila)", "*t = Reservar(Pila)"].map(store => [
            `F(n)\n    s = Reservar(Puntero, 2)\n    s[0] = Reservar(Nodo)\n    t = Reservar(Puntero, 2)\n    ${store}\n    p = t[0]\n    p.Trabajar(n)`, "O(n^2)"
        ]),
        ...["t = [Reservar(Pila)]", "t = []\n    Agregar(t, Reservar(Pila))", "t = []\n    Insertar(t, 0, Reservar(Pila))"].map(store => [
            `F(n)\n    s = Reservar(Puntero, 2)\n    s[0] = Reservar(Nodo)\n    ${store}\n    p = t[0]\n    p.Trabajar(n)`, "O(n^2)"
        ]),
        ["F(n)\n    s = Reservar(Puntero, 2)\n    s[0] = Reservar(Nodo)\n    p = s[0]\n    p.Trabajar(n)", "Θ(1)"],
        // Un bloque de números no guarda ninguno, y de una copia no se sabe qué contiene.
        ["F(n)\n    s = Reservar(Puntero, 2)\n    s[0] = Reservar(Nodo)\n    d = Reservar(Entero32, 2)\n    d[0] = 2 * n\n    p = s[0]\n    p.Trabajar(n)", "Θ(1)"],
        ["F(n, k)\n    t = Copiar([Reservar(Pila)])\n    p = t[0]\n    si k > 0\n        p = Reservar(Nodo)\n    p.Otro(n)", "O(n)"]
    ], methods);

    const report = complexityReportBuilder.build(analyze(`${HEADER}${methods}F(p, n)\n    p.Igual(n)\n`));
    const main = report.functions.find(({ name }) => name === "F");

    // La función que elige es del análisis: ni se lista ni aparece en el grafo.
    assert.deepEqual(report.functions.map(({ name }) => name), ["Vector.Trabajar", "Pila.Trabajar", "Nodo.Trabajar", "Pila.Otro", "Nodo.Otro", "Vector.Igual", "Pila.Igual", "F"]);
    assert.deepEqual(main.callGraph.nodes.map(({ label }) => label), ["F", "Vector.Igual", "Pila.Igual"]);
    assert.equal(main.worst.original.text, "TF(p, n) = T.Igual(p, n)");
    assert.deepEqual(main.worst.interprocedural.traces[0].children.map(({ functionName, children }) => [functionName, children.map(item => item.functionName)]),
        [["Igual, según la estructura", ["Pila.Igual", "Vector.Igual"]]]);
    assert.deepEqual(report.functions.find(({ name }) => name === "Pila.Igual").callGraph.nodes.map(({ label }) => label), ["Pila.Igual", "F"]);
});

// Lo que se libera solo -------------------------------------------------------------------------------------------------

const OWNERS = `Insertar(L, clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.siguiente = Transferir(L.cabeza)
    L.cabeza = Transferir(x)
Sacar(L)
    x = Transferir(L.cabeza)
    si x != NULO
        L.cabeza = Transferir(x.siguiente)
    retornar x
Crear(n)
    L = ReservarConPropiedad(Lista)
    L.cabeza = NULO
    para i = 1 hasta n
        Insertar(PrestarMutable(L), i)
    retornar L
Colgar(x, L)
    x.siguiente = Transferir(L.cabeza)
Pasar(A, B)
    si B.cabeza == NULO
        B.cabeza = Transferir(A.cabeza)
Entregar(L)
    retornar Transferir(L.cabeza)
Nuevo(clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.siguiente = NULO
    retornar x
Una()
    L = ReservarConPropiedad(Lista)
    L.cabeza = NULO
    retornar L
Usar(n)
    L = Crear(n)
    F(PrestarMutable(L), n)
`;

test("liberar lo que reservó la propia función ya está pagado, y un nodo solo es un paso", () => {
    const functions = conclusions(`${OWNERS}F(L, n)\n    escribir n\n`);

    assert.deepEqual([functions.Insertar, functions.Sacar, functions.Crear, functions.Nuevo], ["Θ(1)", "Θ(1)", "Θ(n)", "Θ(1)"]);
    expectConclusions([
        ["F(L, n)\n    M = Crear(n)\n    M.cabeza = NULO", "Θ(n)"],
        ["F(L, n)\n    x = Sacar(L)", "Θ(1)"], ["F(L, n)\n    Sacar(L)", "Θ(1)"], ["F(L, n)\n    x = Sacar(L)\n    Liberar(x)", "Θ(1)"],
        ["F(L, n)\n    para i = 1 hasta n\n        Sacar(L)", "Θ(n)"],
        ["F(L, n)\n    x = Transferir(L.cabeza)\n    L.cabeza = Transferir(x.siguiente)\n    x.siguiente = NULO", "Θ(1)"],
        ["F(L, n)\n    si L.cabeza == NULO\n        L.cabeza = Nuevo(1)", "Θ(1)"],
        // Dos nodos con su propio dueño no se confunden.
        ["F(L, n)\n    x = Sacar(L)\n    a = Nuevo(1)\n    a.siguiente = Transferir(L.cabeza)\n    L.cabeza = Transferir(a)", "Θ(1)"],
        ["F(L, n)\n    M = ReservarConPropiedad(Puntero, n)\n    para i = 0 hasta n - 1\n        M[i] = ReservarConPropiedad(Entero32, 5)", "Θ(n)"]
    ], OWNERS);
    // Sin nada que posea a otro, cada bloque que se libera es uno.
    assert.equal(conclusions("F(a, n)\n    a = ReservarConPropiedad(Entero32, n)\nG(n)\n    F(ReservarConPropiedad(Entero32, n), n)\n").F, "Θ(1)");
});

test("de lo que viene de fuera y posee algo no se sabe cuánto se libera, y se dice dónde", () => {
    const firstLine = (HEADER + OWNERS).split("\n").length;
    const before = place => `Antes de guardar, «${place}» libera el bloque que tenía`;
    const end = name => `Al terminar, «${name}» libera su bloque`;
    // Cada caso: las instrucciones, y qué se dice en cada línea.
    const cases = [
        [["L.cabeza = NULO"], [before("L.cabeza"), 1]],
        [["x = Transferir(L.cabeza)", "escribir x.clave"], [end("x"), 1]],
        [["x = Transferir(L.cabeza)", "x = NULO"], ["Al recibir otro valor, «x» libera su bloque", 2]],
        [["x = Transferir(L.cabeza)", "Liberar(x)"], ["«Liberar» libera el bloque", 2]],
        [["x = Transferir(L.cabeza)", "retornar 1"], [end("x"), 2]],
        [["Entregar(L)"], ["Nadie guarda lo que da «Entregar(L)»: se libera el bloque", 1]],
        [["si n > 0", "    x = Transferir(L.cabeza)"], [end("x"), 2]],
        [["x = Prestar(L.cabeza)", "b = Clonar(x)"], ["«Clonar» copia el bloque", 2]],
        [["x = Nuevo(1)", "p = PrestarMutable(x)", "p.siguiente = Transferir(L.cabeza)"], [end("x"), 1]],
        [["x = Sacar(L)", "Colgar(PrestarMutable(x), L)"], [before("x.siguiente"), 2], [end("x"), 1]],
        [["M = Una()", "Pasar(L, PrestarMutable(M))"], [end("M"), 1]],
        [["M = Una()", "M.cabeza = Transferir(L.cabeza)", "M.cabeza = NULO"], [before("M.cabeza"), 3]],
        [["x = Transferir(L.cabeza)", "si n > 0 y x != NULO", "    L.cabeza = Transferir(x.siguiente)"], [end("x"), 1]],
        [["si n > 0", "    L.cabeza = NULO", "L.cabeza = NULO"], [before("L.cabeza"), 2], [before("L.cabeza"), 3]],
        [["L.cabeza = NULO", "L.cabeza = NULO"], [before("L.cabeza"), 1]]
    ];

    for (const [lines, ...expected] of cases) {
        assert.deepEqual(reasonsOf(`${OWNERS}F(L, n)\n${lines.map(text => `    ${text}`).join("\n")}\n`, "F"), expected.map(([event, line]) =>
            ["CLRS_MEMORY_BLOCKS_UNRESOLVED", `${event} y todo lo que posee, y no se sabe cuántos son.`, firstLine + line]), lines.join("\n"));
    }

    // Varios nodos en un bloque: el primero puede estar suelto y los demás no.
    const grouped = `${OWNERS.replace("Nuevo(clave)\n    x = ReservarConPropiedad(Nodo)", "Nuevo(clave)\n    x = ReservarConPropiedad(Nodo, 2)")}F(L, n)\n    x = Sacar(L)\n`;

    assert.equal(conclusions(grouped).F, "?");

    // Con una referencia débil se llega al mismo bloque.
    assert.equal(conclusions(`${OWNERS.replaceAll("ReservarConPropiedad", "ReservarCompartido")}F(L, n)
    x = Nuevo(1)
    d = ReferenciaDebil(x)
    z = Transferir(x)
    d.siguiente = Transferir(L.cabeza)
`).F, "?");
});

// Lo que no se conoce ----------------------------------------------------------------------------------------------------------

test("un recorrido de una lista o de un árbol dice que no se sabe cuántos nodos hay", () => {
    const next = field => `El ciclo pasa de un nodo a otro con «${field}», y el programa no dice cuántos hay.`;
    const call = field => `La llamada pasa a otro nodo con «${field}», y el programa no dice cuántos hay.`;
    const changes = field => `El número de vueltas depende de «${field}», un dato de la memoria que otro puntero u otra función pueden cambiar.`;
    const line = HEADER.split("\n").length;
    const cases = [
        ["F(x, k)\n    mientras x != NULO y x.clave != k\n        x = x.siguiente\n    retornar x", "CLRS_ITERATION_LINKED_STRUCTURE", next("x.siguiente"), 1],
        ["F(L)\n    p = Prestar(L.cabeza)\n    mientras p != NULO\n        p = Prestar(p.siguiente)", "CLRS_ITERATION_LINKED_STRUCTURE", next("p.siguiente"), 2],
        ["F(x)\n    mientras x != NULO\n        s = x.siguiente\n        Liberar(x)\n        x = s", "CLRS_ITERATION_LINKED_STRUCTURE", next("x.siguiente"), 1],
        ["F(x)\n    mientras x.siguiente != NULO\n        x = x.siguiente", "CLRS_ITERATION_LINKED_STRUCTURE", next("x.siguiente"), 1],
        ["F(x)\n    si x == NULO\n        retornar 0\n    retornar 1 + F(x.siguiente)", "CLRS_RECURRENCE_LINKED_STRUCTURE", call("x.siguiente"), 3],
        ["F(x)\n    si x == NULO\n        retornar VERDAD\n    retornar G(x.siguiente)\nG(x)\n    si x == NULO\n        retornar FALSO\n    retornar F(x.siguiente)",
            "CLRS_RECURRENCE_LINKED_STRUCTURE", call("x.siguiente"), 3],
        ["F(p)\n    mientras *p != 0\n        p = p + 1", "CLRS_ITERATION_MEMORY_VALUE",
            "El número de vueltas depende de «*p», un dato de la memoria que no se conoce.", 1],
        ["F(v)\n    mientras v.cantidad > 0\n        G(v)\nG(v)\n    v.cantidad = v.cantidad - 1", "CLRS_ITERATION_MEMORY_VALUE",
            changes("v.cantidad"), 1],
        ["F(p)\n    RellenarMemoria(p, 0, p[0])", "CLRS_MEMORY_COUNT_UNRESOLVED", "No se conoce con cuántos elementos trabaja «RellenarMemoria».", 1],
        // A través de una variable, de la vuelta de un ciclo o de una variable global.
        ["F(v, u)\n    u.cantidad = 5\n    n = v.cantidad\n    m = 2 * n\n    para i = 1 hasta m\n        escribir i", "CLRS_ITERATION_MEMORY_VALUE", changes("v.cantidad"), 4],
        ["F(r)\n    para i = 0 hasta 1\n        para j = 1 hasta r[i].cantidad\n            escribir j", "CLRS_ITERATION_MEMORY_VALUE",
            "El número de vueltas depende de «r[i].cantidad», un dato de la memoria que no se conoce.", 2],
        ["F(v)\n    para p = v hasta v + 1\n        para i = 1 hasta p.cantidad\n            escribir i", "CLRS_ITERATION_MEMORY_VALUE", changes("p.cantidad"), 2],
        ["G = Reservar(Vector)\nF()\n    para i = 1 hasta G.cantidad\n        escribir i", "CLRS_ITERATION_MEMORY_VALUE", changes("G.cantidad"), 2]
    ];

    for (const [source, code, message, offset] of cases) {
        assert.match(conclusions(source).F, /\?$/u, source);
        // Una sola causa: lo que el análisis no pudo hacer después no la explica mejor.
        assert.deepEqual(reasonsOf(source, "F"), [[code, message, line + offset]], source);
    }

    // Si el programa sí lo dice, se conoce.
    expectConclusions([
        ["F(L, n)\n    x = L.cabeza\n    para i = 1 hasta n\n        x = x.siguiente", "Θ(n)"],
        ["F(L)\n    x = L.cabeza\n    para i = 1 hasta L.cantidad\n        x = x.siguiente", "Θ(L.cantidad)"]
    ]);
});

test("si el dato de la memoria que no se conoce llega a otra función, también se dice cuál es", () => {
    const helpers = `Contar(n)
    para i = 1 hasta n
        escribir i
Vector.Agregar(x)
    este.datos[este.cantidad] = x
    este.cantidad = este.cantidad + 1
Vector.Mostrar()
    para i = 0 hasta este.cantidad - 1
        escribir este.datos[i]
Crear(n)
    v = Reservar(Vector)
    v.cantidad = 0
    v.datos = Reservar(Entero32, n)
    retornar v
`;
    const line = (HEADER + helpers).split("\n").length;
    const depends = (text, isField = true) => `El costo depende de «${text}», un dato de la memoria ${isField ? "que otro puntero u otra función pueden cambiar" : "que no se conoce"}.`;

    for (const [source, message, offset] of [
        ["F(n)\n    v = Crear(n)\n    v.Agregar(1)\n    v.Mostrar()", depends("v.cantidad"), 3],
        ["F(v, u)\n    u.cantidad = 5\n    Contar(v.cantidad)", depends("v.cantidad"), 2],
        ["F(v, u)\n    u.cantidad = 5\n    n = v.cantidad\n    Contar(n)", depends("v.cantidad"), 3],
        ["F(p)\n    Contar(*p)", depends("*p", false), 1],
        ["F(r)\n    r[2].Mostrar()", depends("r[2].cantidad", false), 1],
        ["F(r)\n    Duplicar(r[2])\nDuplicar(p)\n    b = Clonar(p)", depends("Tamano(r[2])", false), 1]
    ]) {
        assert.equal(conclusions(helpers + source).F, "?", source);
        assert.deepEqual(reasonsOf(helpers + source, "F"), [["CLRS_ASYMPTOTIC_MEMORY_VALUE", message, line + offset]], source);
    }
});

test("la firma sólo lleva lo que la función usa de verdad", () => {
    const signatures = source => complexityReportBuilder.build(analyze(HEADER + source)).functions.map(({ signature }) => signature);

    assert.deepEqual(signatures(`Contar(p, n)
    para i = 0 hasta n - 1
        si p[i] == 0
            retornar i
F(M, n, v)
    v.cantidad = v.cantidad + 1
    escribir M[0][0]
    Contar(M[1], n)
`), ["Contar(p, n)", "F(M, n, v)"]);
});

// La presentación -----------------------------------------------------------------------------------------------------------------

test("cada línea se anota una vez, con el puntero por su nombre", () => {
    const source = `${HEADER}${OWNERS}F(L, n)
    L.cabeza = NULO
    M = Crear(n)
    Insertar(PrestarMutable(M), 5)
Vector.Trabajar()
    para i = 1 hasta este.cantidad
        escribir i
Pila.Trabajar()
    escribir 1
G(p)
    p.Trabajar()
`;
    const lines = presentCostLines(analyze(source));
    const at = text => lines.filter(({ line }) => source.split("\n")[line].trim() === text);

    assert.equal(new Set(lines.map(({ line }) => line)).size, lines.length);
    assert.deepEqual(["L.cabeza = NULO", "Insertar(PrestarMutable(M), 5)", "p.Trabajar()", "Vector.Trabajar()"].map(text => at(text).map(item => item.text)),
        [["c", "c", "? MEMORY_BLOCKS_UNRESOLVED"], ["c + TInsertar(M, 5)"], ["T.Trabajar(p, p.cantidad)"], ["Θ(este.cantidad)"]]);
    assert.match(at("p.Trabajar()")[0].hover, /- `Trabajar, según la estructura`: mejor caso O\(este\.cantidad\), peor caso O\(este\.cantidad\)\./u);
});

test("dos valores que se leen igual y no son el mismo se distinguen en la fórmula", () => {
    const [{ worst }] = complexityReportBuilder.build(analyze(`incluir "clrs.lib.std"
F(n)
    a = Aleatorio(1, n)
    b = Aleatorio(1, n)
    para i = a hasta b
        escribir i
`)).functions;

    assert.match(worst.original.text, /1 \+ ⟨Aleatorio⟩_4 - ⟨Aleatorio⟩_3/u);
    assert.match(worst.original.latex, /\\langle \\mathrm\{Aleatorio\} \\rangle_\{4\}/u);
    assert.match(worst.explanations[0].explanation, /⟨Aleatorio⟩_4 es el valor que devolvió Aleatorio en la línea 4\./u);
});

test("un programa sin la biblioteca se analiza igual, y uno con ella no necesita que le den el modelo", () => {
    const { ast } = parseSource(`${HEADER}F(v)\n    para i = 1 hasta v.cantidad\n        escribir i\n`);
    const [{ worst }] = complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(ast)).functions;

    assert.equal(worst.conclusion.notation, "Θ(v.cantidad)");
});

test("la complejidad sólo depende de los campos que influyen en ella", () => {
    const source = `incluir "clrs.lib.mem"\nNodo\n    clave: Entero32\n    siguiente: Puntero\nF(x)\n    mientras x != NULO\n        x = x.siguiente\nG(x, A)\n    leer x.clave\n    para i = 1 hasta A[0]\n        escribir i\nH(n)\n    para i = 1 hasta n\n        escribir i\nK(x, n)\n    x.clave = 5\n    para i = 1 hasta n\n        escribir i\n`;
    const { functions } = complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(parseSource(source).ast));

    assert.deepEqual(functions.map(({ name, best, worst }) => [name, best.conclusion?.notation, worst.conclusion?.notation]), [
        ["F", "No determinado", "No determinado"], ["G", "Θ(1)", "No determinado"],
        ["H", "Θ(n)", "Θ(n)"], ["K", "Θ(n)", "Θ(n)"]
    ]);

    // Lo que se calcula para llegar al campo también cuenta, una vez.
    const program = describeMemory(parseSource(`incluir "clrs.lib.mem"\nNodo\n    a: Puntero\n    b: Entero32\nF(n)\n    retornar n\nG(n)\n    retornar n\nz = F(1).a[G(2)].b`).ast);
    const calls = [];

    walkAST(program.statements.at(-1), ({ type, identifier }) => { if (type === "FunctionCall") { calls.push(identifier.name); } });
    assert.deepEqual(calls, ["F", "G"]);
});

test("la complejidad no afirma nada de un ciclo cuyo límite cambia con un puntero", () => {
    const orders = source => complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(parseSource(`incluir "clrs.lib.mem"\n${source}`).ast))
        .functions.map(({ name, best, worst }) => [name, best.conclusion?.notation, worst.conclusion?.notation]);

    assert.deepEqual(orders("F(p, n)\n    *p = 5\n    para i = 1 hasta n\n        escribir i\n" +
        // `q` es otro nombre del bloque de `A`: escribir en él cambia el límite del ciclo.
        "G(A, n)\n    A[1] = 5\n    q = A + 1\n    q[0] = n\n    para i = 1 hasta A[1]\n        escribir i\n" +
        "H(n)\n    para i = 1 hasta n - 1\n        escribir i\n"), [
        ["F", "Θ(n)", "Θ(n)"],
        ["G", "No determinado", "No determinado"],
        ["H", "Θ(n)", "Θ(n)"]
    ]);
});

test("la complejidad no afirma nada de una función que libera una lista que recibe", () => {
    const source = `incluir "clrs.lib.mem"\nNodo\n    clave: Entero32\n    siguiente: Puntero\nCrear(n)\n    x = ReservarConPropiedad(Nodo)\n    x.clave = n\n    x.siguiente = NULO\n    retornar x\nConsumir(x)\n    escribir 1\nContar(n)\n    para i = 1 hasta n\n        escribir i\n` +
        main("a = Crear(1)", "a.siguiente = Crear(2)", "Consumir(Transferir(a))", "Contar(5)");

    for (const text of [source, source.replaceAll("ReservarConPropiedad", "ReservarCompartido")]) {
        const { ast } = parseSource(text);
        const costs = new CostAnalysisVisitor().costAnalysis(ast, { semanticModel: createSemanticModel(ast) });
        const { functions } = complexityReportBuilder.build(costs);
        const find = name => functions.find(item => item.name === name);

        assert.equal(find("Consumir").worst.conclusion.notation, "No determinado");
        assert.match(find("Consumir").worst.reasons[0].message, /Al terminar, «x» libera su bloque y todo lo que posee/u);
        assert.equal(find("Contar").worst.conclusion.notation, "Θ(n)");
    }
});
