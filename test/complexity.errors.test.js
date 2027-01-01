import assert from "node:assert/strict";
import test from "node:test";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const LOOP = "    para i = 1 hasta n\n        escribir i\n";
const SQUARE = "    para i = 1 hasta n\n        para j = 1 hasta n\n            escribir j\n";
/** Lo que llaman estas pruebas. */
const COMMON = `Contar(n)
    s = 0
    para i = 1 hasta n
        s = s + i
    retornar s
Retirar(saldo, monto)
    Asegurar(monto > 0, "El monto debe ser positivo")
    si monto > saldo
        LanzarError("Saldo insuficiente")
    retornar saldo - monto
Validos(A[])
    para i = 0 hasta Longitud(A) - 1
        Asegurar(A[i] > 0, "Hay uno negativo")
    retornar VERDAD
Falla(texto)
    escribir "Error: " + texto
    LanzarError(texto)
`;

function analyze(source, functionName = "F") {
    const { summary, report } = analyzeCoverageCase({ source, functionName, scenario: "both" });

    return { ...summary.functions.find(({ name }) => name === functionName).scenarios, report };
}

/** El mejor y el peor caso, los dos demostrados. */
function exact(source, best, worst = best) {
    const found = analyze(COMMON + source);

    for (const [claim, expected] of [[found.best, best], [found.worst, worst]]) {
        assert.deepEqual([claim.outcome, claim.notation], ["exact", `O(${expected})`], source);
    }
}

/** El peor caso no se demuestra que ocurra, pero nunca es más que eso. */
function atMost(source, worst) {
    const { worst: claim } = analyze(COMMON + source);

    assert.deepEqual([claim.outcome, claim.notation], ["upper-bound", `O(${worst})`], source);
}

const unknown = source => assert.equal(analyze(COMMON + source).worst.outcome, "unknown", source);

test("lo que va después de un error no se ejecuta, como después de retornar", () => {
    for (const exit of ['LanzarError("no")', "TerminarPrograma(1)", 'retornar LanzarError("no")', 'x = LanzarError("no")', 'Falla("no")', "retornar 0"]) {
        exact(`F(n)\n    ${exit}\n${LOOP}`, "1");
        exact(`F(n)\n    si n < 0\n        ${exit}\n${LOOP}`, "n");
        exact(`F(A[], n)\n    si A[0] == 5\n        ${exit}\n${LOOP}`, "1", "n");
        exact(`F(A[], n)\n    para i = 1 hasta n\n        si A[i] < 0\n            ${exit}\n    retornar 1`, "1", "n");
        exact(`F(A[], x)\n    para i = 0 hasta Longitud(A) - 1\n        si A[i] == x\n            retornar i\n    ${exit}`, "1", "n");
        // También es un caso base.
        exact(`F(n)\n    si n <= 0\n        ${exit}\n    retornar F(n - 1)`, "n");
    }
    exact(`F(A[], n)\n    para i = 1 hasta n\n        Asegurar(A[i] > 0, "no")\n    retornar 1`, "1", "n");
    exact(`F(n)\n    Asegurar(n >= 0, "no")\n${LOOP}`, "n");
    exact(`F(n)\n    Asegurar(EsEntero(n) y n >= 0, "no")\n${LOOP}`, "n");
    exact(`F(n)\n    si no EsNumero(n)\n        LanzarError("no")\n${LOOP}`, "n");
    atMost(`F(n)\n    Asegurar(n <= 10, "no")\n${LOOP}`, "n");
});

test("quien llama a una función que falla tampoco sigue", () => {
    exact(`F(n)\n    Falla("no")\n${SQUARE}`, "1");
    // Si lo decide al empezar, se sabe con qué llamadas.
    exact(`V(k)\n    Asegurar(k >= 0, "no")\nF(n)\n    V(n)\n${LOOP}`, "n");
    exact(`V(k)\n    si k < 0\n        Falla("no")\nW(k)\n    V(k)\nF(n)\n    W(n + 1)\n${LOOP}`, "n");
    // Si no, sólo se afirma lo que vale en los dos casos.
    atMost(`V(x)\n    Asegurar(x != 5, "no")\nF(A[], n)\n    V(A[0])\n${LOOP}`, "n");
    atMost(`F(A[])\n    Validos(A)\n    para i = 1 hasta Longitud(A)\n        para j = 1 hasta Longitud(A)\n            escribir j`, "n^2");
    for (const line of ["x = Falla(\"a\") + Contar(n)", "si Validos(A) y Contar(n) > 0\n        escribir n", "escribir Contar(n), Validos(A)"]) {
        assert.notEqual(analyze(`${COMMON}F(A[], n)\n    ${line}\n${SQUARE}`).best.outcome, "exact", line);
    }
    // En el nivel principal también.
    assert.equal(presentCostLines(analyze(`${COMMON}F(n)\n    retornar n\nescribir F(1)\nFalla("no")\nescribir F(2)`).report).length,
        presentCostLines(analyze(`${COMMON}F(n)\n    retornar n\nescribir F(1)\nFalla("no")`).report).length);
});

test("una recursión que comprueba lo que recibe cuesta lo mismo que sin comprobarlo", () => {
    for (const check of ["Asegurar(n >= 0, \"no\")", "si n < 0\n        LanzarError(\"no\")", "si n < 0\n        Falla(\"no\")"]) {
        exact(`F(n)\n    ${check}\n    si n == 0\n        retornar 1\n    retornar n * F(n - 1)`, "n");
        exact(`F(n)\n    ${check}\n    si n <= 1\n        retornar n\n    retornar F(n - 1) + F(n - 2)`, "1.618034^n");
        exact(`F(n, a, b, c)\n    ${check}\n    si n == 0\n        retornar 0\n    retornar F(n - 1, a, c, b) + 1 + F(n - 1, c, b, a)`, "2^n");
    }
    exact("F(n)\n    Asegurar(n >= 1, \"no\")\n    si n == 1\n        retornar 1\n    Contar(n)\n    retornar F(Piso(n / 2)) + F(Piso(n / 2))", "n log n");
    exact("F(A[], x, l, r)\n    si l > r\n        LanzarError(\"no está\")\n    m = Piso((l + r) / 2)\n    si A[m] == x\n        retornar m\n    si A[m] < x\n        retornar F(A, x, m + 1, r)\n    retornar F(A, x, l, m - 1)", "1", "log n");
    // Aquí la segunda llamada sí puede fallar: con n = 1, recibe -1.
    assert.notEqual(analyze("F(n)\n    Asegurar(n >= 0, \"no\")\n    si n == 0\n        retornar 0\n    retornar F(n - 1) + F(n - 2)").best.outcome, "exact");
});

test("Intentar cuesta lo que cuesta la función a la que llama", () => {
    exact("F(n)\n    retornar Intentar(Contar, [n])", "n");
    exact("F(a, b)\n    retornar Intentar(Retirar, [a, b])", "1");
    exact("F(n)\n    para i = 1 hasta n\n        Intentar(Contar, [i])", "n^2");
    exact("F(A[])\n    retornar Intentar(Validos, [A])", "1", "n");
    exact("F(A[])\n    retornar Intentar(Mapear, [A, Absoluto])", "n");
    exact("F(n)\n    g = Contar\n    retornar Intentar(g, [n])", "n");
    exact("G(f, n)\n    retornar Intentar(f, [n])\nF(n)\n    retornar G(Contar, n)", "n");
    exact("F(n)\n    Dentro(x)\n        para i = 1 hasta n\n            escribir x\n        LanzarError(\"no\")\n    Intentar(Dentro, [1])", "n");
    exact("F(n)\n    si n <= 0\n        LanzarError(\"fin\")\n    Intentar(F, [n - 1])\n    Contar(n)", "n^2");
    // Después se sigue, también si siempre falla. No, si termina el programa.
    exact(`F(n)\n    Intentar(Falla, ["no"])\n${SQUARE}`, "n^2");
    exact(`F(n)\n    Intentar(LanzarError, ["no"])\n${LOOP}`, "n");
    exact(`F(n)\n    Intentar(TerminarPrograma, [1])\n${SQUARE}`, "1");
    exact(`Salir()\n    TerminarPrograma(1)\nF(n)\n    Intentar(Salir, [])\n${SQUARE}`, "1");
    // Una del programa que se llama igual es la suya.
    exact("Intentar(n, x)\n    retornar n\nF(n)\n    retornar Intentar(n, [n])", "1");

    for (const source of ["F(f, n)\n    retornar Intentar(f, [n])", "F(n)\n    datos = [n]\n    retornar Intentar(Contar, datos)", "F(r)\n    retornar Intentar(LeerArchivo, [r])"]) {
        unknown(source);
    }
});

test("el valor que da Intentar puede ser NULO, y el arreglo, el mismo que recibió", () => {
    exact("Mitad(n)\n    Asegurar(n >= 0, \"no\")\n    retornar Piso(n / 2)\nF(n)\n    Contar(Mitad(n))", "n");
    exact("Mitad(n)\n    retornar Piso(n / 2)\nF(n)\n    m = Intentar(Mitad, [n])\n    Contar(m)", "n");
    unknown("Mitad(n)\n    Asegurar(n != 7, \"no\")\n    retornar Piso(n / 2)\nF(n)\n    m = Intentar(Mitad, [n])\n    Contar(m)");
    // `B` es `A`, si no falla: lo que se le añade también es de `A`.
    for (const given of ["Intentar(Igual, [A])", "A o []"]) {
        const { best, worst } = analyze(`Igual(A[])\n    Asegurar(Longitud(A) != 7, "no")\n    retornar A
F(A[])\n    B = ${given}\n    mientras Longitud(A) > 0\n        x = ExtraerUltimo(A)\n        Agregar(B, x)`);

        assert.notEqual(best.outcome, "exact", given);
        assert.notEqual(worst.outcome, "exact", given);
    }
});

test("la memoria que se libera al fallar se cuenta, o no se afirma nada", () => {
    const memory = body => `incluir "clrs.lib.std"
incluir "clrs.lib.mem"
Nodo
    sig: Puntero
Pila
    cima: Puntero
    cantidad: Entero32
Lista(n)
    cabeza = NULO
    para i = 1 hasta n
        p = ReservarConPropiedad(Nodo)
        p.sig = Transferir(cabeza)
        cabeza = Transferir(p)
    retornar cabeza
Rota(n)
    cabeza = Lista(n)
    LanzarError("no")
Quitar(pila)
    Asegurar(pila.cantidad > 0, "Está vacía")
    nodo = Transferir(pila.cima)
    pila.cima = Transferir(nodo.sig)
    pila.cantidad = pila.cantidad - 1
Vaciar(pila)
    todo = Transferir(pila.cima)
    LanzarError("no")
Soltar(q)
    q = NULO
${body}`;
    const outcomeOf = (body, name) => { const { worst } = analyze(memory(body), name); return `${worst.outcome} ${worst.notation}`; };

    // La que reservó ella misma no cuesta más que reservarla.
    assert.equal(outcomeOf("F(n)\n    p = Intentar(Lista, [n])"), "exact O(n)");
    assert.equal(outcomeOf("F(n)\n    p = Intentar(Rota, [n])"), "exact O(n)");
    // `Quitar` falla antes de sacar nada, y `Vaciar`, con toda la pila: al fallar la libera.
    assert.equal(outcomeOf("F(pila)\n    Intentar(Quitar, [pila])"), "exact O(1)");
    assert.equal(outcomeOf("F(pila)\n    Intentar(Vaciar, [pila])"), "unknown O(?)");
    assert.equal(outcomeOf("Otra(pila)\n    Vaciar(pila)\nF(pila)\n    Intentar(Otra, [pila])"), "unknown O(?)");
    assert.equal(outcomeOf("F(n)\n    p = Lista(n)\n    Saca()\n        q = Transferir(p)\n        LanzarError(\"no\")\n    Intentar(Saca, [])"), "unknown O(?)");
    // Lo que da puede tener dueño: quien lo recibe lo libera.
    assert.equal(outcomeOf("F(n)\n    p = Intentar(Lista, [n])\n    Soltar(Transferir(p))", "Soltar"), "unknown O(?)");
});

test("el informe enseña los errores como se escribieron", () => {
    const source = `F(n)
    Asegurar(n >= 0, "no")
    si n == 7
        LanzarError("no")
    r = Intentar(Retirar, [n, 5])
    TerminarPrograma(0)
    escribir "nunca"
G(f)
    retornar Intentar(f, [1])
`;
    const { report } = analyze(COMMON + source);
    const first = (`incluir "clrs.lib.std"\n${COMMON}`).split("\n").length;
    const lines = new Map(presentCostLines(report).map(({ line, text }) => [line - first + 2, text]));
    const built = new ComplexityReportBuilder().build(report);
    const find = name => built.functions.find(item => item.name === name);

    assert.deepEqual([2, 4, 5, 6, 7].map(line => lines.get(line) ?? null), ["c", "c", "c + TIntentar·Retirar(n, 5)", "c", null]);
    for (const { text } of [find("F").best.original, find("F").worst.original, find("Retirar").worst.original]) { assert.doesNotMatch(text, /\b0\b|ObtenerError/u); }
    assert.deepEqual(built.functions.map(({ name }) => name), ["Contar", "Retirar", "Validos", "Falla", "F", "G"]);
    assert.deepEqual(find("F").callGraph.nodes.map(({ label }) => label).sort(), ["F", "Retirar"]);
    assert.match(JSON.stringify(find("G")), /El costo de Intentar es el de la función que recibe, y aquí no se sabe cuál es|No se sabe lo que cuesta «f» aquí/u);
});

test("lo medido queda dentro de lo que se afirma, también si falla", async () => {
    const source = `${COMMON}F(A[], n)
    Asegurar(n >= 0, "no")
    si Intentar(Validos, [A]) == NULO
        LanzarError("no")
    para i = 1 hasta n
        para j = 1 hasta n
            Intentar(Retirar, [i, j])`;
    const { best, worst } = analyze(source);

    assert.deepEqual([worst.notation, best.outcome === "exact"], ["O(n^2 + m)", false]);

    const { invoke } = await compileMeasuredFunction(source, "F");
    const steps = async (values, n) => (await invoke([values, n])).steps;

    assert.ok(await steps([1, -1, 1, 1], 100) < 60);
    assert.ok(await steps([1, 1], 40) > 40 * 40);
});
