import assert from "node:assert/strict";
import test from "node:test";

import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { MEMORY_EDITOR_HELP } from "../src/standard-library/memory/MemoryCatalog.js";
import { createMemory, createMemoryFromSource } from "./support/MemoryHarness.js";
import { compile, diagnose, main, MEM, run } from "./support/MemoryPrograms.js";
import { createOwnershipProgram, describeFailure } from "./support/OwnershipPrograms.js";
import { createRandom } from "./support/RandomPrograms.js";

/** La propiedad en `clrs.lib.mem`: cada bloque tiene un dueño, y se libera solo cuando él termina. */

const NODE = "Nodo\n    clave: Entero32\n    siguiente: Puntero\n";
/** `Crear` da un nodo de 16 bytes sin dueño todavía. */
const FUNCTIONS = `Crear(n)
    x = ReservarConPropiedad(Nodo)
    x.clave = n
    x.siguiente = NULO
    retornar x
Guardar(x)
    escribir "recibe", x.clave
`;
const HEADER = `${MEM}incluir "clrs.lib.std"\n${NODE}${FUNCTIONS}`;
const FIRST_LINE = HEADER.split("\n").length;

/** Ejecuta a la vez varios `Principal`, cada uno con lo que debe escribir. Al final no queda nada sin liberar. */
async function expectOutput(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}escribir MemoriaEnUso()\n`)));

    results.forEach(({ status, output, errors }, index) => {
        const [lines, expected] = cases[index];

        assert.deepEqual([output, errors, status], [[...expected, "0"], [], 0], lines.join("\n"));
    });
}

/** Lo mismo con programas que se detienen: el mensaje y la línea de `Principal`, desde 1, donde ocurre. */
async function expectErrors(cases) {
    const results = await Promise.all(cases.map(([lines]) => run(`${HEADER}${main(...lines)}`, { input: "7\n" })));

    results.forEach(({ status, errors }, index) => {
        const [lines, message, line = lines.length] = cases[index];

        assert.equal(errors[1]?.trim(), message, lines.join("\n"));
        assert.match(errors[2], new RegExp(`ínea ${FIRST_LINE + line}(?:,|$)`, "u"), message);
        assert.equal(status, 70);
    });
}

const chooseHow = (name, { isStored = false } = {}) => `«${name}» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño. ` +
    `«Transferir(${name})» pasa la propiedad${isStored ? "" : `, «Prestar(${name})» deja usarlo`} y «Clonar(${name})» crea otro bloque igual.`;
const loosePointer = (name, instead) => `«${name}» tiene la propiedad de su bloque, y no da punteros a sus elementos, ` +
    `que podrían usarse después de liberarlo. ${instead}.`;
const ANY_LOOSE_POINTER = "Un bloque con propiedad no da punteros a sus elementos, que podrían usarse después de liberarlo. Usa sus índices, como en «datos[1]».";
const WHERE = "Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.";
const IN_ARRAY = `Un arreglo no puede ser dueño de un bloque, porque no tiene un final donde liberarlo. ${WHERE}`;
const IN_MANUAL = `Un bloque de la memoria manual no puede ser dueño de otro, porque sólo termina si el programa lo libera. ${WHERE}`;

// Cuándo se libera ----------------------------------------------------------------------------------

test("un bloque se libera cuando termina su variable, cuando recibe otro valor y al devolver otra cosa", () => expectOutput([
    [["a = Crear(1)", "escribir MemoriaEnUso()", "a = Crear(2)", "escribir a.clave, MemoriaEnUso()", "a = 5", "escribir a, MemoriaEnUso()"],
        ["16", "2 16", "5 0"]],
    // En cada vuelta del ciclo y al salir de cada bloque, sea cual sea el nombre.
    [["para i = 1 hasta 2", "    a = Crear(i)", "    escribir MemoriaEnUso()", "si VERDAD", "    a = Crear(3)", "    escribir a.clave, MemoriaEnUso()", "escribir MemoriaEnUso()"],
        ["16", "16", "3 16", "0"]],
    // La variable es del bloque donde se creó, no de donde se cambia.
    [["a = NULO", "mientras a == NULO", "    a = Crear(4)", "escribir a.clave, MemoriaEnUso()"], ["4 16"]],
    [["a = Crear(1)", "Liberar(a)", "escribir MemoriaEnUso()", "a = Crear(2)", "escribir a.clave"], ["0", "2"]],
    [["a = Crear(1)", "a.siguiente = Crear(2)", "Liberar(a.siguiente)", "b = Crear(3)", "a = NULO", "escribir MemoriaEnUso()"], ["16"]],
    [["a = Crear(1)", "para a = 1 hasta 2", "    escribir a, MemoriaEnUso()"], ["1 0", "2 0"]]
]));

test("un parámetro es dueño de lo que recibe, y `retornar` lo entrega a quien llamó", async () => {
    const { output, errors } = await run(`${HEADER}Pasar(x, vuelve)
    copia = Clonar(x)
    para i = 1 hasta 3
        otra = Crear(i)
        si i == vuelve
            retornar otra
    si vuelve == 0
        retornar x
    retornar x.clave
Cambiar(x)
    x = Crear(9)
    escribir x.clave, MemoriaEnUso()
    retornar NULO o x
Profunda(n)
    a = Crear(n)
    si n > 0
        retornar Profunda(n - 1)
    retornar MemoriaEnUso()
${main(
        "a = Pasar(Crear(7), 2)", "escribir a.clave, MemoriaEnUso()",
        "a = Pasar(Transferir(a), 0)", "escribir a.clave, MemoriaEnUso()",
        "escribir Pasar(Transferir(a), 5), MemoriaEnUso()",
        "a = Cambiar(Crear(1))", "escribir a.clave, MemoriaEnUso()",
        // Una por cada llamada que todavía no ha terminado.
        "escribir Profunda(9)"
    )}escribir MemoriaEnUso()\nPrincipal()\n`);

    assert.deepEqual(output, ["2 16", "2 16", "2 0", "9 16", "9 16", "176", "0", ...["2 16", "2 16", "2 0", "9 16", "9 16", "176"]]);
    assert.deepEqual(errors, []);
});

test("lo que da una llamada y nadie guarda se libera al terminar la instrucción", () => expectOutput([
    [["Crear(1)", "ReservarConPropiedad(Entero32, 9)", "escribir MemoriaEnUso()"], ["0"]],
    [["a = Crear(1)", "Clonar(a)", "escribir MemoriaEnUso()", "Transferir(a)", "escribir MemoriaEnUso()"], ["16", "0"]],
    [["escribir Crear(5).clave, MemoriaEnUso()", "escribir Crear(1) == Crear(1), Tamano(Crear(1))", "escribir MemoriaEnUso()"], ["5 16", "FALSO 16", "0"]],
    [["si Crear(5).clave == 5", "    escribir MemoriaEnUso()"], ["0"]],
    [["i = 0", "mientras Crear(i).clave < 2", "    escribir i, MemoriaEnUso()", "    i = i + 1"], ["0 0", "1 0"]],
    [["para i = Crear(1).clave hasta Crear(3).clave paso Crear(1).clave", "    escribir i, MemoriaEnUso()"], ["1 0", "2 0", "3 0"]],
    [["Crear(1).clave = 5", "a = Clonar(Crear(3))", "escribir a.clave, MemoriaEnUso()"], ["3 16"]],
    [["a = NULO o Crear(1)", "b = Crear(2) y Crear(3)", "c = Crear(4) o NULO", "escribir a.clave, b.clave, c.clave, MemoriaEnUso()"], ["1 3 4 48"]],
    // Un argumento que la función no recibe.
    [["Guardar(Crear(1), Crear(2))", "escribir MemoriaEnUso()"], ["recibe 1", "0"]]
]));

test("con un error también se libera lo que tenían las variables", async () => {
    const { output, errors } = await run(`incluir "clrs.lib.tst"\n${HEADER}Fallar(x, n)
    a = Crear(1)
    para i = 1 hasta 3
        b = Crear(i)
        escribir MemoriaEnUso()
        escribir n[i]
Probar()
    Fallar(Crear(2), 5)
ProbarCopia()
    a = Crear(1)
    a.siguiente = Crear(2)
    a.siguiente.siguiente = Crear(3)
    Liberar(a.siguiente.siguiente)
    b = Clonar(a)
${main("escribir AfirmarError(Probar, [])", "escribir MemoriaEnUso()", "AfirmarError(ProbarCopia, [])", "escribir MemoriaEnUso()")}`);

    assert.deepEqual(output, ["48", "«n» contiene un número y no tiene posiciones. Sólo se leen posiciones de arreglos y cadenas.", "0", "0"]);
    assert.deepEqual(errors, []);
});

// Quién es el dueño ---------------------------------------------------------------------------------

test("un campo o una posición también es dueño, y con él se libera todo lo que posee", () => expectOutput([
    [["a = Crear(1)", "a.siguiente = Crear(2)", "a.siguiente.siguiente = Crear(3)", "escribir MemoriaEnUso()",
        // Quitar el de en medio.
        "a.siguiente = Transferir(a.siguiente.siguiente)", "escribir a.siguiente.clave, a.siguiente.siguiente, MemoriaEnUso()",
        "a.siguiente = NULO", "escribir MemoriaEnUso()"], ["48", "3 NULO 32", "16"]],
    [["n = ReservarConPropiedad(Puntero, 3)", "n[0] = Crear(1)", "n[2] = Transferir(n[0])", "escribir n[0], n[2].clave, MemoriaEnUso()",
        "RellenarMemoria(n, NULO, 3)", "escribir MemoriaEnUso()"], ["NULO 1 40", "24"]],
    [["n = ReservarConPropiedad(Nodo, 2)", "n[1].siguiente = Crear(5)", "b = Transferir(n[1].siguiente)", "escribir n[1].siguiente, b.clave"], ["NULO 5"]],
    [["n = ReservarConPropiedad(Puntero)", "*n = Crear(1)", "*n = Crear(2)", "escribir (*n).clave, MemoriaEnUso()", "b = Transferir(*n)", "escribir *n, b.clave"],
        ["2 24", "NULO 2"]],
    // Un bloque con dueño puede señalar a uno manual, pero no lo libera.
    [["m = Reservar(Nodo)", "a = Crear(1)", "a.siguiente = m", "a = NULO", "escribir MemoriaEnUso()", "Liberar(m)"], ["16"]],
    // Copiar encima de un dueño lo cambia, así que se libera lo que tenía.
    [["a = Crear(1)", "b = Crear(2)", "b.siguiente = Crear(3)", "CopiarMemoria(b, a, 1)", "escribir b.clave, b.siguiente, MemoriaEnUso()"], ["1 NULO 32"]]
]));

test("una lista larga se libera, se clona y se recorre sin agotar la pila", () => expectOutput([
    [["lista = NULO", "para i = 1 hasta 60000", "    x = Crear(i)", "    x.siguiente = Transferir(lista)", "    lista = Transferir(x)",
        "copia = Clonar(lista)", "escribir MemoriaEnUso()", "lista = NULO", "total = 0",
        "mientras copia != NULO", "    total = total + copia.clave", "    copia = Transferir(copia.siguiente)", "escribir total, MemoriaEnUso()"],
    ["1920000", "1800030000 0"]]
]));

test("un árbol se construye, se rota y se recorre pasando la propiedad", async () => {
    const { output, errors } = await run(`${MEM}Arbol
    clave: Entero32
    izquierda: Puntero
    derecha: Puntero

Poner(raiz, clave)
    si raiz == NULO
        raiz = ReservarConPropiedad(Arbol)
        raiz.clave = clave
        raiz.izquierda = NULO
        raiz.derecha = NULO
    sino si clave < raiz.clave
        raiz.izquierda = Poner(Transferir(raiz.izquierda), clave)
    sino
        raiz.derecha = Poner(Transferir(raiz.derecha), clave)
    retornar raiz

RotarIzquierda(x)
    arriba = Transferir(x.derecha)
    x.derecha = Transferir(arriba.izquierda)
    arriba.izquierda = Transferir(x)
    retornar arriba

Recorrer(raiz)
    si raiz != NULO
        Recorrer(Transferir(raiz.izquierda))
        escribir raiz.clave
        Recorrer(Transferir(raiz.derecha))

${main("raiz = NULO", "para i = 0 hasta 6", "    raiz = Poner(Transferir(raiz), (i * 5) % 7)", "raiz = RotarIzquierda(Transferir(raiz))",
        "escribir \"raíz\", raiz.clave, MemoriaEnUso()", "Recorrer(Transferir(raiz))", "escribir MemoriaEnUso()")}`);

    assert.deepEqual(output, ["raíz 5 168", "0", "1", "2", "3", "4", "5", "6", "0"]);
    assert.deepEqual(errors, []);
});

test("clonar copia todo lo que se posee, y sólo la dirección de lo que es manual", () => expectOutput([
    [["m = Reservar(Nodo)", "m.clave = 9", "a = Crear(1)", "a.siguiente = Crear(2)", "a.siguiente.siguiente = m", "b = Clonar(a)",
        "a.siguiente.clave = 7", "escribir b.siguiente.clave, b.siguiente == a.siguiente, b.siguiente.siguiente == m, MemoriaEnUso()", "Liberar(m)",
        "z = Clonar(NULO)", "escribir z"], ["2 FALSO VERDAD 80", "NULO"]]
]));

test("redimensionar conserva al dueño, y libera lo que tenían los elementos que ya no caben", () => expectOutput([
    [["n = ReservarConPropiedad(Puntero, 3)", "para i = 0 hasta 2", "    n[i] = Crear(i)", "n = Redimensionar(n, 1)", "escribir n[0].clave, MemoriaEnUso()",
        // Al crecer se muda, y sus nodos siguen siendo suyos.
        "relleno = Crear(5)", "n = Redimensionar(n, 9)", "n[8] = Transferir(n[0])", "escribir n[0], n[8].clave, MemoriaEnUso()"],
    ["0 24", "NULO 0 104"]],
    [["a = ReservarConPropiedad(Entero32)", "a[0] = 7", "b = Redimensionar(a, 5)", "escribir b[0], MemoriaEnUso()", "Redimensionar(b, 6)", "escribir MemoriaEnUso()"],
        ["7 20", "0"]],
    // Al volver a crecer no queda rastro del que se perdió.
    [["n = ReservarConPropiedad(Puntero, 2)", "n[1] = Crear(1)", "n = Redimensionar(n, 1)", "n = Redimensionar(n, 2)", "m = ReservarConPropiedad(Puntero, 2)",
        "CopiarMemoria(m, n, 2)", "escribir MemoriaEnUso()"], ["32"]]
]));

// Lo que no se puede hacer -----------------------------------------------------------------------------

test("un bloque con dueño no se copia: en cada sitio donde se guardaría hay que elegir", () => expectErrors([
    [["a = Crear(1)", "b = a"], chooseHow("a")],
    [["a = Crear(1)", "b = (a)"], chooseHow("a")],
    [["a = Crear(1)", "b = NULO o a"], chooseHow("a")],
    [["a = Crear(1)", "Guardar(a)"], chooseHow("a")],
    [["a = Crear(1)", "b = Crear(2)", "b.siguiente = a"], chooseHow("a", { isStored: true })],
    [["a = Crear(1)", "b = Crear(2)", "b.siguiente = Crear(3)", "b.siguiente.siguiente = a"], chooseHow("a", { isStored: true })],
    [["a = Crear(1)", "a.siguiente = Crear(2)", "b = a.siguiente"], chooseHow("a.siguiente")],
    [["a = Crear(1)", "n = ReservarConPropiedad(Puntero)", "n[0] = a"], chooseHow("a", { isStored: true })],
    [["n = ReservarConPropiedad(Puntero)", "n[0] = Crear(1)", "Guardar(n[0])"], chooseHow("n[0]")],
    [["x = ReservarConPropiedad(Puntero)", "*x = Crear(1)", "b = *x"], chooseHow("*x")],
    [["a = Crear(1)", "a.siguiente = ReservarConPropiedad(Puntero)", "a.siguiente[0] = Crear(2)", "b = a.siguiente[0]"], chooseHow("a.siguiente[0]")],
    [["a = Crear(1)", "F()", "    retornar a", "b = F()"], chooseHow("a"), 3],
    [["f = Guardar", "a = Crear(1)", "f(a)"], chooseHow("a")]
]));

test("una variable que transfirió su bloque no se puede usar hasta que recibe otro", async () => {
    const moved = "«a» ya no tiene su bloque: se transfirió en la línea " + (FIRST_LINE + 2) + ".";
    const uses = ["escribir a.clave", "escribir a", "escribir \"a\" + a", "escribir a == NULO", "escribir b == a", "escribir a[0].clave", "escribir (*a).clave",
        "a.clave = 5", "leer a.clave", "c = a", "c = Transferir(a)", "c = Clonar(a)", "Liberar(a)", "Guardar(a)", "escribir Tamano(a)", "mientras a != NULO\n        x = 1"];

    await expectErrors([
        ...uses.map(use => [["a = Crear(1)", "b = Transferir(a)", use], moved]),
        // El orden importa también dentro de una instrucción.
        [["a = Crear(1)", "a.siguiente = Transferir(a)"], moved],
        [["a = Crear(1)", "Guardar(Transferir(a), a.clave)"], moved],
        [["a = Crear(1)", "F()", "    retornar Transferir(a)", "b = F()", "escribir a.clave"], moved.replace(/\d+/u, FIRST_LINE + 3)]
    ]);
    await expectOutput([
        [["a = Crear(1)", "b = Transferir(a)", "a = Crear(2)", "t = Transferir(a)", "a = Transferir(b)", "b = Transferir(t)", "a = Transferir(a)",
            "escribir a.clave, b.clave, MemoriaEnUso()"], ["1 2 32"]],
        // De `NULO` no hay nada que pasar, y la variable sigue sirviendo.
        [["a = NULO", "b = Transferir(a)", "escribir a, b, a == NULO"], ["NULO NULO VERDAD"]]
    ]);
});

test("los usos de la memoria manual y los de la propiedad no se mezclan", () => expectErrors([
    [["a = ReservarConPropiedad(Entero32, 4)", "p = a + 1"], ANY_LOOSE_POINTER],
    [["a = ReservarConPropiedad(Entero32, 4)", "p = Direccion(a[2])"], loosePointer("a", "Usa sus índices, como en «a[2]»")],
    [["a = ReservarConPropiedad(Entero32, 4)", "p = Direccion(*a)"], loosePointer("a", "Usa sus índices, como en «a[1]»")],
    [["a = Crear(1)", "p = Direccion(a.clave)"], loosePointer("a", "Usa «a.clave» directamente")],
    [["a = ReservarConPropiedad(Entero32, 4)", "para p = a hasta a", "    escribir *p"], loosePointer("a", "Usa sus índices, como en «a[1]»"), 2],
    [["a = ReservarConPropiedad(Entero32)", "a[0] = 3", "p = BuscarEnMemoria(a, 3, 1)"], ANY_LOOSE_POINTER],
    [["a = Reservar(Nodo)", "b = Transferir(a)"],
        "«a» apunta a un bloque de la memoria manual, que no tiene dueño: el puntero se copia con «=», y el bloque se libera con «Liberar»."],
    [["a = Reservar(Nodo)", "b = Clonar(a)"],
        "«Clonar» copia bloques con propiedad, y éste es de la memoria manual. Reserva otro y usa «CopiarMemoria»."],
    [["A = [7]", "b = Transferir(A[0])"], "«A[0]» es un número y no tiene ningún bloque que transferir."],
    [["f = Transferir", "b = f(5)"], "«Transferir» necesita la variable, el campo o la posición que tiene el bloque, como en «Transferir(datos)»."]
]));

test("un arreglo normal no puede ser dueño de un bloque", () => expectErrors([
    [["A = [Crear(1)]"], IN_ARRAY],
    [["a = Crear(1)", "A = [5, a]"], IN_ARRAY],
    [["A = []", "A[0] = Crear(1)"], IN_ARRAY],
    [["A = []", "a = Crear(1)", "A[0] = a"], IN_ARRAY],
    [["A = [[]]", "A[0][0] = Crear(1)"], IN_ARRAY],
    [["A = []", "Agregar(A, Crear(1))"], IN_ARRAY],
    [["A = []", "a = Crear(1)", "Insertar(A, 0, a)"], IN_ARRAY]
]));

test("un bloque manual tampoco puede ser dueño de otro", () => expectErrors([
    [["x = Reservar(Nodo)", "x.siguiente = Crear(1)"], IN_MANUAL],
    [["n = ReservarEnCero(Puntero, 2)", "n[1] = Crear(1)"], IN_MANUAL],
    [["n = Reservar(Puntero)", "*n = Crear(1)"], IN_MANUAL],
    [["x = Reservar(Nodo)", "p = Direccion(x.siguiente)", "*p = Crear(1)"], IN_MANUAL],
    [["a = Crear(1)", "a.siguiente = Reservar(Puntero)", "a.siguiente[0] = Crear(2)"], IN_MANUAL],
    // Con una variable lo dice a la primera, sin proponer antes que la transfiera.
    [["x = Reservar(Nodo)", "a = Crear(1)", "x.siguiente = a"], IN_MANUAL],
    [["n = Reservar(Puntero)", "a = Crear(1)", "n[0] = a"], IN_MANUAL],
    [["n = Reservar(Puntero)", "a = Crear(1)", "*n = a"], IN_MANUAL],
    [["x = Reservar(Nodo)", "a = Crear(1)", "x.siguiente = Transferir(a)"], IN_MANUAL]
]));

test("cada error de propiedad dice qué pasó", () => expectErrors([
    [["a = Crear(1)", "a.siguiente = Crear(2)", "a.siguiente.siguiente = Transferir(a)"], "Este bloque quedaría dentro de sí mismo, y nada podría liberarlo."],
    [["a = Crear(1)", "a.siguiente = Crear(2)", "a.siguiente.siguiente = Transferir(a.siguiente)"], "Este bloque quedaría dentro de sí mismo, y nada podría liberarlo."],
    [["n = ReservarConPropiedad(Puntero, 2)", "n[0] = Crear(1)", "n = Redimensionar(n, 90)", "n[0].siguiente = Transferir(n)"],
        "Este bloque quedaría dentro de sí mismo, y nada podría liberarlo."],
    [["n = ReservarConPropiedad(Nodo, 2)", "x = Transferir(n[0])"],
        "«n[0]» es una estructura «Nodo» entera. Se usa campo a campo, como en «n[0].clave», y se copia con «CopiarMemoria»."],
    [["a = Crear(1)", "Liberar(a)", "escribir a.clave"], `«a» apunta a un bloque que se liberó en la línea ${FIRST_LINE + 2}. Se había reservado en la línea 7.`],
    // Al calcular el valor se puede perder el sitio donde se iba a guardar.
    [["a = Crear(1)", "a.siguiente = Crear(2)", "F()", "    a.siguiente = NULO", "a.siguiente.siguiente = F()"],
        "«a.siguiente» apunta a un bloque que se liberó solo, cuando su dueño terminó o recibió otro valor. Se había reservado en la línea 7."],
    [["a = Crear(1)", "Liberar(a)", "b = a"], `«a» apunta a un bloque que se liberó en la línea ${FIRST_LINE + 2}. Se había reservado en la línea 7.`],
    [["a = Crear(1)", "Liberar(a)", "Liberar(a)"], `Este bloque ya se liberó en la línea ${FIRST_LINE + 2}. Se había reservado en la línea 7.`],
    [["a = Crear(1)", "a.siguiente = Crear(2)", "Liberar(a.siguiente)", "b = Clonar(a)"],
        `«Clonar» copia también lo que posee el bloque, y una parte ya se liberó en la línea ${FIRST_LINE + 3}.`],
    [["a = Crear(1)", "a.siguiente = Crear(2)", "b = Crear(3)", "CopiarMemoria(b, a, 1)"],
        "«CopiarMemoria» no copia el campo «siguiente» del elemento 0, que es dueño de su bloque: tendría dos dueños. «Transferir» pasa la propiedad y «Clonar» crea otro bloque igual."],
    [["n = ReservarConPropiedad(Puntero, 2)", "RellenarMemoria(n, Crear(1), 2)"], "«RellenarMemoria» guarda lo mismo en varios elementos, y un bloque sólo tiene un dueño."],
    [["a = ReservarConPropiedad(Nodo)", "escribir a.siguiente"], "«a.siguiente» no tiene ningún valor todavía. Asígnale uno antes de leerlo."],
    [["a = ReservarConPropiedad(Nodo)", "b = Transferir(a.siguiente)"], "«a.siguiente» no tiene ningún valor todavía. Asígnale uno antes de leerlo."],
    [["a = ReservarConPropiedad(Real64, 200000000)"],
        "No hay memoria para los 1 600 000 000 bytes que pide «ReservarConPropiedad»: el programa ya usa 0, y puede llegar a 1 073 741 824."],
    [["a = ReservarConPropiedad(Real64)", "a = Redimensionar(a, 200000000)"],
        "No hay memoria para los 1 600 000 000 bytes que pide «Redimensionar»: el programa ya usa 8, y puede llegar a 1 073 741 824."]
]));

test("las variables del programa terminan con él, también las de otro archivo", async () => {
    const files = { "/p/lista.clrs": `${HEADER}comun = Crear(50)\ncomun.siguiente = Crear(51)\n` };
    const [linked, moved, manual, read, given] = await Promise.all([
        run(`incluir "./lista.clrs"\n${main("comun.siguiente = NULO", "escribir comun.clave, MemoriaEnUso()")}comun = Crear(60)\nescribir comun.clave, MemoriaEnUso()\n`, { files }),
        run(`incluir "./lista.clrs"\n${main("a = Transferir(comun)", "escribir a.siguiente.clave", "escribir comun.clave")}`, { files }),
        // Sólo se avisa de lo manual: lo demás se libera solo.
        run(`${HEADER}x = Reservar(Nodo)\ny1 = Crear(2)\ny1.siguiente = x\n`),
        // `leer` también cambia una variable, aunque sea de fuera de la función.
        run(`${HEADER}a = Crear(1)\nLeer()\n    leer a\nLeer()\nescribir a, MemoriaEnUso()\n`, { input: "7\n" }),
        run(`${HEADER}${main("a = Crear(1)", "retornar a")}`)
    ]);

    assert.deepEqual([linked.output, linked.errors], [["50 16", "60 16"], []]);
    assert.deepEqual([moved.output, moved.errors[1].trim()], [["51"], "«comun» ya no tiene su bloque: se transfirió en la línea 3."]);
    assert.deepEqual(manual.errors, [
        "⚠ Quedó memoria sin liberar: 1 bloque, 16 bytes.",
        `  Línea ${FIRST_LINE}: 1 bloque, 16 bytes`,
        "  «Liberar» libera un bloque cuando ya no se necesita."
    ]);
    assert.deepEqual([read.output, read.errors], [["> 7 0"], []]);
    assert.deepEqual(given.errors, []);
});

/** Programas al azar frente a un modelo que no libera nada. `CLRS_MEMORY_SEED` elige otra semilla. */
test("un bloque existe mientras tenga algún dueño, también con operaciones al azar", async () => {
    const first = Number(process.env.CLRS_MEMORY_SEED ?? 1);
    const programs = Array.from({ length: 4 }, (_, index) => createOwnershipProgram(createRandom(first + index), 40));
    const results = await Promise.all(programs.map(({ source }) => run(source)));

    results.forEach(({ output, errors }, index) => {
        const { output: expected, lost } = programs[index];

        assert.deepEqual(output.map(line => line.startsWith("! ") ? `! ${describeFailure(line)}` : line), expected, `semilla ${first + index}`);
        assert.equal([...errors.join("\n").matchAll(/sin liberar[^:]*: (\d+) bloque/gu)].reduce((total, [, blocks]) => total + Number(blocks), 0), lost, `semilla ${first + index}`);
    });
});

// Lo que se genera ----------------------------------------------------------------------------------------

/** El código de cada función del programa, sin su nombre codificado. */
function functionsOf(source) {
    const code = compile(source);
    const own = code.slice(code.lastIndexOf("// MEMORY"));

    return Object.fromEntries([...own.matchAll(/^(?:async )?function \$clrs\$\w+\$f\$([0-9a-f]+)\([^]*?^\}/gmu)]
        .map(([text, name]) => [Buffer.from(name, "hex").toString("latin1"), text]));
}

test("sólo se vigila lo que puede ser dueño de un bloque", () => {
    const others = `${MEM}${NODE}Ordenacion(A, n)
    para i = 1 hasta n - 1
        clave = A[i]
        j = i - 1
        mientras j >= 0 y A[j] > clave
            A[j + 1] = A[j]
            j = j - 1
        A[j + 1] = clave
    retornar A
Manual(n)
    p = Reservar(Nodo, n)
    q = p
    p.siguiente = q
    Liberar(q)
`;
    const manual = functionsOf(others + main("escribir Ordenacion([3, 1], 2)", "Manual(2)"));
    const owned = functionsOf(others + FUNCTIONS + main("a = Crear(1)", "n = a.clave", "si n > 0", "    m = n", "    escribir Ordenacion([3, 1], 2), m",
        "Manual(2)", "Guardar(Transferir(a))", "escribir Crear(1).clave", "escribir 5"));
    const positions = functionsOf(`${MEM}F(n)\n    A = [1, 2]\n    a = A[0]\n    b = n[0]\n    retornar a\n` +
        main("n = ReservarConPropiedad(Puntero)", "n[0] = ReservarConPropiedad(Entero32)", "F(Transferir(n))"));
    const setsOf = (name, functions = owned) => [...functions[name].matchAll(/\.set\("(\w+)"/gu)].map(match => match[1]);

    // Una función sin dueños es la misma, aunque el resto del programa los tenga.
    assert.deepEqual([owned.Ordenacion, owned.Manual], [manual.Ordenacion, manual.Manual]);
    assert.doesNotMatch(Object.values(manual).join("\n"), /owners|unowned|present|discard/u);

    // De las demás, un ámbito por bloque de código que tenga alguno, y sólo esas variables.
    assert.deepEqual(["Principal", "Guardar", "Crear"].map(name => setsOf(name)), [["a"], ["x"], ["x"]]);
    assert.equal(owned.Principal.match(/openOwners/gu).length, 1);
    // Sólo termina algo la instrucción que deja algo suelto.
    assert.equal(owned.Principal.match(/\.settle\(/gu).length, 1);
    // Lo que sale de un arreglo normal nunca es un dueño; lo que sale de un bloque, quizá.
    assert.deepEqual(setsOf("F", positions), ["n", "b"]);
});

test("una función guardada en una variable también recibe y devuelve la propiedad", () => expectOutput([
    [["f = Guardar", "a = Crear(4)", "f(Transferir(a))", "escribir MemoriaEnUso()", "h = Crear", "b = h(5)", "escribir b.clave, MemoriaEnUso()", "h(6)", "escribir MemoriaEnUso()"],
        ["recibe 4", "0", "5 16", "16"]]
]));

test("la memoria con dueños funciona a partir de su fuente, sin nada de sus módulos", () => {
    for (const { memory, types, owners } of [createMemory(), createMemoryFromSource()]) {
        const outer = owners.openOwners();
        const inner = owners.openOwners();
        const reserve = () => memory.reserve(types.POINTER, 2, { isOwned: true, place: 1 });
        const first = inner.set("a", reserve());

        memory.write(first, 0, reserve(), "a");
        outer.set("b", memory.clone(first, 2));
        assert.equal(memory.measure().inUse, 64);
        assert.throws(() => outer.set("c", first), /ya tiene un dueño/u);

        const moved = memory.transfer(first, "a", 3);

        assert.equal(String(first), "transferido");
        inner.set("a", null);
        assert.equal(memory.measure().inUse, 64, "ya no era de `a`");
        inner.keep(moved);
        inner.close();
        assert.equal(memory.measure().inUse, 32);
        outer.close();
        assert.deepEqual([memory.measure().inUse, memory.blocks().length], [0, 0]);
    }
});

// Editor -----------------------------------------------------------------------------------------------------

test("el editor señala lo que nunca se puede transferir", () => {
    const messages = (...lines) => diagnose(HEADER + lines.join("\n")).map(({ code, message, location }) => [code, message, location.startColumn]);
    const place = "«Transferir» necesita la variable, el campo o la posición que tiene el bloque, como en «Transferir(datos)».";

    assert.deepEqual(messages("a = Crear(1)", "b = Transferir(a)", "c = Transferir(b.siguiente)", "n = ReservarConPropiedad(Puntero)", "Transferir(n[0])", "Transferir(*n)",
        "z = NULO", "Transferir(z)"), []);
    for (const [text, message] of [
        ["x = Transferir()", place], ["x = Transferir(5)", place], ["x = Transferir(NULO)", place],
        ["x = Transferir(Crear(1))", "Lo que devuelve «Crear» todavía no tiene dueño: se guarda o se pasa sin «Transferir»."],
        ["n = 5\nx = Transferir(n)", "«n» es un número y no tiene ningún bloque que transferir."],
        ["n = Crear(1)\nx = Transferir(n.clave)", "«n.clave» es un número y no tiene ningún bloque que transferir."]
    ]) {
        assert.deepEqual(messages(text).map(([code, found]) => [code, found]), [["CLRS_OWNER_EXPECTED", message]], text);
    }
    assert.deepEqual(messages("x = ReservarConPropiedad(5)").map(([, message]) => message),
        ["«ReservarConPropiedad» necesita un tipo en su primer argumento, como en «ReservarConPropiedad(Entero32, 10)»."]);
    for (const name of ["ReservarConPropiedad", "Transferir", "Clonar"]) { assert.match(MEMORY_EDITOR_HELP[name].documentation, /En Rust: /u); }
});

test("la complejidad no afirma nada de una función que libera lo que recibe", () => {
    const source = `${HEADER}Consumir(x)\n    escribir 1\nContar(n)\n    para i = 1 hasta n\n        escribir i\n${main("Consumir(Crear(1))", "Contar(5)")}`;

    for (const text of [source, source.replaceAll("ReservarConPropiedad", "ReservarCompartido")]) {
        const { ast } = parseSource(text);
        const costs = new CostAnalysisVisitor().costAnalysis(ast, { semanticModel: new SemanticAnalyzer().analyze(ast) });
        const { functions } = complexityReportBuilder.build(costs);
        const find = name => functions.find(item => item.name === name);

        assert.equal(find("Consumir").worst.conclusion.notation, "No determinado");
        assert.match(find("Consumir").worst.original.text, /lo que se libera solo al terminar una función/u);
        assert.equal(find("Contar").worst.conclusion.notation, "Θ(n)");
    }
});
