import assert from "node:assert/strict";
import test from "node:test";

import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { DiagramExpressionVisitor } from "../src/diagram/model/DiagramExpressionVisitor.js";
import { CLRSCorrectionPlanner } from "../src/language/corrections/index.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { parseSource, tryParseSource } from "../src/language/LanguageFrontend.js";
import { compile, diagnose, main, MEM, run } from "./support/MemoryPrograms.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** Los punteros de `clrs.lib.mem`: `*`, `Direccion`, avanzar, comparar y copiar zonas. */

// Escritura --------------------------------------------------------------------------------

/** El árbol con paréntesis donde agrupa la gramática. */
function shape(node) {
    switch (node.type) {
        case "Dereference": return `*⟨${shape(node.pointer)}⟩`;
        case "Identifier": return node.name;
        case "Access": return `${node.identifier.name}[${node.indexes.map(shape).join("][")}]`;
        case "GroupExpression": return shape(node.expression);
        case "BinaryExpression": return `{${shape(node.left)} ${node.operator} ${shape(node.right)}}`;
        case "UnaryExpression": return `${node.operator}⟨${shape(node.operand)}⟩`;
        case "FunctionCall": return `${node.identifier.name}(${node.arguments.map(shape).join(", ")})`;
        default: return String(node.value);
    }
}

test("`*` se aplica antes que cualquier operación, y después de los índices", () => {
    const read = source => {
        const [{ left, right, identifiers }] = parseSource(source).ast.statements;

        return identifiers ? identifiers.map(shape).join(", ") : `${shape(left)} = ${shape(right)}`;
    };

    for (const [source, expected] of [
        ["*p = 5", "*⟨p⟩ = 5"],
        ["**q = *p + 1", "*⟨*⟨q⟩⟩ = {*⟨p⟩ + 1}"],
        ["x = 2 * *p * *q", "x = {{2 * *⟨p⟩} * *⟨q⟩}"],
        ["x = -*p ^ 2", "x = -⟨{*⟨p⟩ ^ 2}⟩"],
        ["*(p + 1) = *p[0]", "*⟨{p + 1}⟩ = *⟨p[0]⟩"],
        ["*F(1) = (5\n* 3)", "*⟨F(1)⟩ = {5 * 3}"],
        ["leer *p, a, b[1]", "*⟨p⟩, a, b[1]"]
    ]) {
        assert.equal(read(source), expected, source);
    }

    // La ubicación cubre el asterisco: ahí se señalan sus errores.
    const { left } = parseSource("x = 1\n**q = 5").ast.statements[1];

    assert.deepEqual(left.location, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 3 });
    assert.deepEqual(left.pointer.location, { startLine: 2, startColumn: 2, endLine: 2, endColumn: 3 });
});

test("una línea que empieza con `*` y no guarda nada explica las dos posibilidades", () => {
    for (const source of ["x = 5\n* 3", "x = 5\n* 3 + 2", "x = 5\n*p"]) {
        const [error] = tryParseSource(source).errors;

        assert.equal(error.location.startLine, 2);
        assert.equal(error.message, "Una línea que empieza con «*» guarda un valor donde apunta un puntero, como «*p = 5». " +
            "Si continúa la expresión anterior, enciérrala toda entre paréntesis.");
    }
    assert.equal(tryParseSource("x = *").errors[0].message, "Después de «*» se esperaba una expresión, pero se encontró el final de la línea.");
});

test("el formato no separa `*` de su puntero y conserva la multiplicación", () => {
    const source = "* p=5\n* * q = 2* * p\n*( p+1 ) =- * p\nleer * p,*q\nescribir 2*(p+1),* p[ 0 ],a*b, a / * p\nF(* p,- * p)";
    const format = text => new CLRSFormatter().format(text, { ast: parseSource(text).ast });
    const formatted = "*p = 5\n**q = 2 * *p\n*(p + 1) = -*p\nleer *p, *q\nescribir 2 * (p + 1), *p[0], a * b, a / *p\nF(*p, -*p)";

    assert.equal(format(source), formatted);
    assert.equal(format(formatted), formatted);
    // El diagrama escribe lo mismo.
    const { left, right } = parseSource("*(p + 1) = 2 * **q").ast.statements[0];
    const visitor = new DiagramExpressionVisitor();

    assert.deepEqual([visitor.visit(left), visitor.visit(right)], ["*(p + 1)", "2 * **q"]);
});

// Avisos del editor --------------------------------------------------------------------------

test("el editor señala un `*` que nunca apunta a nada y una dirección que no lo es", () => {
    const messages = source => diagnose(source).map(({ message, location }) => [location.startLine, location.startColumn, message]);
    const power = " Una potencia se escribe con «^».";

    assert.deepEqual(messages(MEM + "p = Reservar(Entero32, 3)\n*p = 1\n**p = 2\nx = (p + 1)\nx[-1] = *Direccion(p[1]) + *Direccion(*p)\nleer *p"), []);
    assert.deepEqual(messages("x = 2 ** 3\nz = 2 ** x"), [
        [1, 8, `«*» necesita un puntero, y «3» es un número.${power}`],
        [2, 8, `«*» necesita un puntero, y «x» es un número.${power}`]
    ]);
    assert.deepEqual(messages(MEM + "A = [1]\nz = *A\nz = *\"a\"\nB = NULO\n*B = 1"), [
        [3, 5, "«*» necesita un puntero, y «A» es un arreglo. El primer elemento de un arreglo es «A[0]»."],
        [4, 5, "«*» necesita un puntero, y «\"a\"» es una cadena."],
        [6, 1, "«*» necesita un puntero, y «B» es NULO."]
    ]);
    assert.deepEqual(messages(MEM + "x = 5\nz = Direccion(x)\nz = Direccion(5)\nz = Direccion()"), [
        [3, 15, "«x» es una variable, y las variables no están en esta memoria. La dirección de un elemento es «Direccion(x[0])»."],
        [4, 15, "«Direccion» necesita una posición de un bloque, como en «Direccion(datos[0])»."],
        [5, 5, "«Direccion(posicion)» recibe 1 argumento, y aquí no hay ninguno. Falta «posicion»."]
    ]);
});

test("un puntero admite índices negativos; un arreglo, no", () => {
    const codes = source => diagnose(source).map(({ code, location }) => [code, location.startLine]);

    assert.deepEqual(codes(MEM + "F(p)\n    retornar p[-1]\nescribir F(Reservar(Entero32) + 1)"), []);
    assert.deepEqual(codes(MEM + "A = [1]\nescribir A[-1]\np = Reservar(Entero32)\nescribir p[0.5]"),
        [["CLRS_INVALID_INDEXING", 3], ["CLRS_INVALID_INDEXING", 5]]);
    assert.deepEqual(codes("F(p)\n    retornar p[-1]"), [["CLRS_INVALID_INDEXING", 2]]);
});

test("sin la biblioteca, `*` ofrece agregarla", () => {
    const source = "F(p)\n    retornar **p + 2 ** p\n";
    const diagnostics = diagnose(source);
    const text = "accede a donde apunta un puntero, y es de «clrs.lib.mem». Para usarlo, agrega «incluir \"clrs.lib.mem\"» al inicio del archivo.";

    assert.deepEqual(diagnostics.map(({ code, message }) => [code, message]), [
        ["CLRS_LIBRARY_NOT_INCLUDED", `«**p» ${text}`],
        ["CLRS_LIBRARY_NOT_INCLUDED", `«*p» ${text} Si querías una potencia, se escribe con «^».`]
    ]);

    const [correction] = new CLRSCorrectionPlanner().planInequivocalCorrections({ sourceCode: source, diagnostics });

    assert.match(correction.title, /Agregar «incluir "clrs\.lib\.mem"»/u);
});

test("`*p = 5` usa la variable, no la declara: el editor la encuentra donde se creó", () => {
    const sourceCode = MEM + "p = Reservar(Entero32)\n*p = 5\nescribir *p";
    const service = new LanguageIntelligenceService();

    for (const line of [3, 4]) {
        const hover = service.getHover({ sourceCode, snapshot: null, position: { line, column: line === 3 ? 2 : 11 } });

        assert.equal(hover.signature, "variable p");
        assert.match(hover.documentation, /línea 2\.$/u);
    }
});

// Ejecución -------------------------------------------------------------------------------------

test("leer y escribir a través de un puntero, recorrer un bloque y pasar punteros a funciones", async () => {
    const { output, errors, status } = await run(MEM + `Sumar(p, fin)
    total = 0
    mientras p < fin
        total = total + *p
        p = p + 1
    retornar total

Intercambiar(a, b)
    temporal = *a
    *a = *b
    *b = temporal

` + main(
        "datos = Reservar(Entero32, 5)",
        "para p = datos hasta datos + 4",
        "    *p = (p - datos + 1) * 10",
        "escribir Sumar(datos, datos + 5)",
        "Intercambiar(datos, Direccion(datos[4]))",
        "escribir datos[0], datos[4]",
        // Un `para` puede dar su último paso fuera del bloque, también hacia atrás.
        "para p = datos + 4 bajahasta datos paso 3",
        "    escribir *p",
        "q = Reservar(Puntero)",
        "*q = datos + 2",
        "**q = 7",
        "escribir datos[2], **q, *q[0], *q == Direccion(datos[2]), *q != datos, q == NULO",
        "leer *(datos + 1)",
        "escribir datos[1], datos, \"en \" + (datos + 1), 1 + datos",
        "escribir datos == datos + 1 - 1, datos + 1 >= datos, 5 - 3, 5 < 3",
        "Liberar(q)",
        "Liberar(datos)"
    ), { input: "33\n" });

    assert.deepEqual(output.map(line => line.replace(/^> /u, "")), [
        "150", "50 10", "10", "20", "7 7 7 VERDAD VERDAD FALSO", "33 0x1000 en 0x1004 0x1004", "VERDAD VERDAD 2 FALSO"
    ]);
    assert.deepEqual([errors, status], [[], 0]);
});

test("copiar, mover, rellenar, comparar y buscar cuentan elementos", async () => {
    const { output, errors } = await run(MEM + main(
        "a = Reservar(Entero32, 5)",
        "para i = 0 hasta 4",
        "    a[i] = i",
        "b = Reservar(Entero32, 5)",
        "CopiarMemoria(b, a, 5)",
        "escribir CompararMemoria(a, b, 5)",
        "MoverMemoria(a + 1, a, 4)",
        "escribir a[0], a[1], a[2], a[3], a[4]",
        "escribir CompararMemoria(a, b, 5), CompararMemoria(b, a, 5), CompararMemoria(a, b, 1)",
        "RellenarMemoria(a + 1, 9, 2)",
        "escribir a[0], a[1], a[2], a[3], BuscarEnMemoria(a, 9, 5) - a, BuscarEnMemoria(a, 8, 5)",
        "letras = Reservar(Caracter, 2)",
        "RellenarMemoria(letras, \"ñ\", 2)",
        "escribir *BuscarEnMemoria(letras, \"ñ\", 2)",
        "Liberar(a)", "Liberar(b)", "Liberar(letras)"
    ));

    assert.deepEqual(output, ["0", "0 0 1 2 3", "-1 1 0", "0 9 9 2 1 NULO", "ñ"]);
    assert.deepEqual(errors, []);
});

test("buscar un puntero en un arreglo encuentra el que lleva al mismo sitio, como con «==»", async () => {
    const { output, errors } = await run(`${MEM}incluir "clrs.lib.std"\nNodo\n    clave: Entero32\n    siguiente: Puntero\n` + main(
        "d = Reservar(Entero32, 3)", "x = Reservar(Nodo)", "x.siguiente = d + 1", "s = ReservarCompartido(Nodo)", "r = ReferenciaDebil(s)",
        "A = [NULO, d, x.siguiente, d + 2, 7]",
        "escribir Contiene(A, d), Contiene(A, d + 1), Contiene(A, x.siguiente), Contiene(A, x), Contiene([r], ReferenciaDebil(s))",
        "escribir IndiceDe(A, Direccion(d[2])), IndiceDe(A, d + 3), IndiceDe(A, x.siguiente), IndiceDe(A, NULO), IndiceDe(A, 7), Contiene(A, 8)",
        "Liberar(d)", "e = Reservar(Entero32, 3)",
        // Otro bloque en la misma dirección no es el mismo sitio.
        "escribir e, d, Contiene(A, e), Contiene(A, d)",
        "Liberar(e)", "Liberar(x)"
    ));

    assert.deepEqual(output, ["VERDAD VERDAD VERDAD FALSO VERDAD", "3 -1 2 0 4 FALSO", "0x1000 0x1000 FALSO VERDAD"]);
    assert.deepEqual(errors, []);
});

test("cada error con punteros dice qué pasó", async () => {
    const block = ["d = Reservar(Entero32, 5)", "RellenarMemoria(d, 1, 5)"];
    const cases = [
        [["Liberar(d)", "escribir *d"], "«d» apunta a un bloque que se liberó en la línea 7. Se había reservado en la línea 5."],
        [["Liberar(d)", "p = d + 1"], "El puntero apunta a un bloque que se liberó en la línea 7. Se había reservado en la línea 5."],
        [["p = d + 5", "escribir *p"], "«*p» está fuera del bloque, que tiene 5 elementos: del 0 al 4. «p» apunta justo después del último."],
        [["p = d + 6"], "El puntero quedaría en el elemento 6 de un bloque que tiene 5 elementos: del 0 al 4. Sólo puede llegar hasta justo después del último."],
        [["escribir *(d - 1)"], "El puntero quedaría en el elemento -1 de un bloque que tiene 5 elementos: del 0 al 4. Sólo puede llegar hasta justo después del último."],
        [["p = Reservar(Puntero, 2)", "escribir *p"], "«*p» no tiene ningún valor todavía. «ReservarEnCero» da un bloque lleno de ceros."],
        [["p = ReservarEnCero(Puntero, 2)", "escribir **p"], "«*p» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]»."],
        [["Usar(5)"], "«*» necesita un puntero, y «p» es un número."],
        [["Usar([1])"], "«*» necesita un puntero, y «p» es un arreglo. El primer elemento de un arreglo es «p[0]»."],
        [["*(d + 2) = 3.5"], "«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3.5. Para quitar los decimales usa «Piso»."],
        [["p = d + 0.5"], "Un puntero avanza un número entero de elementos, y recibió 0.5."],
        [["p = d + d"], "Dos punteros no se pueden sumar. Restarlos da los elementos que hay entre ellos."],
        [["p = d * 2"], "Un puntero sólo se puede avanzar con «+» y «-», restar a otro o comparar."],
        [["escribir d < Reservar(Entero32)"], "Los dos punteros son de bloques distintos: sólo se puede medir u ordenar dentro del mismo."],
        [["A = [1]", "p = Direccion(A[0])"], "«A» es un arreglo y no está en esta memoria. Reserva un bloque para tener la dirección de sus elementos."],
        [["f = Direccion", "escribir f(d)"], "«Direccion» necesita una posición de un bloque, como en «Direccion(datos[0])»."],
        [["CopiarMemoria(d, d + 1, 3)"], "«CopiarMemoria» no puede copiar entre dos zonas que se pisan. «MoverMemoria» sí puede."],
        [["CopiarMemoria(d + 1, d, 5)"], "«CopiarMemoria» llegaría al elemento 5 de un bloque que tiene 5 elementos: del 0 al 4."],
        [["MoverMemoria(d, Reservar(Real32, 5), 5)"], "«MoverMemoria» necesita dos bloques del mismo tipo, y recibió uno de «Entero32» y otro de «Real32»."],
        [["RellenarMemoria(d, 1, -1)"], "«RellenarMemoria» necesita una cantidad entera, desde cero, y recibió -1."],
        [["escribir BuscarEnMemoria(Reservar(Entero32, 3), 1, 3)"], "«BuscarEnMemoria» llegó a un elemento sin valor: el 0 de su bloque. «ReservarEnCero» da un bloque lleno de ceros."],
        [["CopiarMemoria(NULO, d, 1)"], "«CopiarMemoria» necesita un puntero, y recibió NULO."]
    ];
    const results = await Promise.all(cases.map(([lines]) => run(`${MEM}Usar(p)\n    escribir *p\n${main(...block, ...lines)}`)));

    results.forEach(({ status, errors }, index) => {
        assert.deepEqual([errors[1]?.trim(), status], [cases[index][1], 70], cases[index][0].join("; "));
    });
});

/** Expresiones al azar con punteros a un bloque de 12 números, y lo que deben valer. */
test("las expresiones con punteros valen lo que un evaluador independiente", async () => {
    const VALUES = [3, -1, 4, 1, -5, 9, 2, 6, -5, 3, 5, 8];
    const random = createRandom(Number(process.env.CLRS_MEMORY_SEED ?? 7));
    const PRECEDENCE = { sum: 1, product: 2, sign: 3, power: 4, prefix: 5, atom: 6 };
    const wrap = (node, minimum) => node.level >= minimum ? node.text : `(${node.text})`;
    const integer = limit => Math.floor(random() * limit);

    /** Un puntero: `at` es el elemento al que apunta. */
    function pointer(depth) {
        const choice = depth === 0 ? integer(2) : integer(5);

        if (choice < 1) { return pick(random, [{ text: "d", at: 0 }, { text: "p", at: 3 }, { text: "q", at: 8 }].map(item => ({ ...item, level: PRECEDENCE.atom }))); }
        if (choice < 2) { const at = integer(12); return { text: `Direccion(d[${at}])`, at, level: PRECEDENCE.atom }; }

        const base = pointer(depth - 1);
        const to = integer(12);
        const moved = to - base.at;

        if (moved < 0) { return { text: `${wrap(base, PRECEDENCE.sum)} - ${-moved}`, at: to, level: PRECEDENCE.sum }; }
        return choice < 4
            ? { text: `${wrap(base, PRECEDENCE.sum)} + ${moved}`, at: to, level: PRECEDENCE.sum }
            : { text: `${moved} + ${wrap(base, PRECEDENCE.product)}`, at: to, level: PRECEDENCE.sum };
    }

    function number(depth) {
        const choice = integer(depth === 0 ? 4 : 9);
        const target = pointer(2);

        if (choice === 0) { const value = integer(5); return { text: String(value), value, level: PRECEDENCE.atom }; }
        if (choice === 1) { const at = integer(12); return { text: `${pick(random, [`p[${at - 3}]`, `d[${at}]`, `q[${at - 8}]`])}`, value: VALUES[at], level: PRECEDENCE.atom }; }
        if (choice < 4) { return { text: `*${wrap(target, PRECEDENCE.prefix)}`, value: VALUES[target.at], level: PRECEDENCE.prefix }; }
        if (choice === 4) {
            const other = pointer(2);

            return { text: `${wrap(target, PRECEDENCE.sum)} - ${wrap(other, PRECEDENCE.product)}`, value: target.at - other.at, level: PRECEDENCE.sum };
        }

        const [left, right] = [number(depth - 1), number(depth - 1)];

        if (choice === 5) { return { text: `-${wrap(left, PRECEDENCE.power)}`, value: -left.value, level: PRECEDENCE.sign }; }
        if (choice === 6) { return { text: `${wrap(left, PRECEDENCE.prefix)} ^ 2`, value: left.value ** 2, level: PRECEDENCE.power }; }
        if (choice === 7) { return { text: `${wrap(left, PRECEDENCE.product)} * ${wrap(right, PRECEDENCE.sign)}`, value: left.value * right.value, level: PRECEDENCE.product }; }

        const [sign, value] = random() < 0.5 ? ["+", left.value + right.value] : ["-", left.value - right.value];

        return { text: `${wrap(left, PRECEDENCE.sum)} ${sign} ${wrap(right, PRECEDENCE.product)}`, value, level: PRECEDENCE.sum };
    }

    function comparison() {
        const [left, right] = [pointer(2), pointer(2)];
        const [operator, value] = pick(random, [
            ["==", left.at === right.at], ["!=", left.at !== right.at], ["<", left.at < right.at],
            [">", left.at > right.at], ["<=", left.at <= right.at], [">=", left.at >= right.at]
        ]);

        return { text: `${left.text} ${operator} ${right.text}`, value };
    }

    const expressions = Array.from({ length: 400 }, (_, index) => index % 4 === 0 ? comparison() : number(3));
    // La mitad en una función: ahí los punteros son parámetros, y no se sabe que lo son.
    const half = expressions.length / 2;
    const { output, errors } = await run(`${MEM}Calcular(d, p, q)\n${expressions.slice(half).map(({ text }) => `    escribir ${text}`).join("\n")}\n` + main(
        "d = Reservar(Entero32, 12)",
        ...VALUES.map((value, index) => `d[${index}] = ${value}`),
        "p = Direccion(d[3])", "q = d + 8",
        ...expressions.slice(0, half).map(({ text }) => `escribir ${text}`),
        "Calcular(d, p, q)", "Liberar(d)"
    ));

    assert.deepEqual(errors, []);
    expressions.forEach(({ text, value }, index) => {
        assert.equal(output[index], typeof value === "boolean" ? value ? "VERDAD" : "FALSO" : String(value === 0 ? 0 : value), text);
    });
});

// Lo demás ------------------------------------------------------------------------------------------

test("sin punteros no cambia ninguna operación, y con ellos sólo las que podrían serlo", () => {
    const body = "F(a, b)\n    retornar a - b < 3 y a == b\n" + main("escribir F(1, 2)");

    assert.equal(compile(MEM + body), compile(`\n${body}`));

    const code = compile(MEM + main("n = 5", "p = Reservar(Entero32, n)", "escribir n - 1 < 3, p == NULO, n == 5")).split("// MEMORY")[1];

    assert.doesNotMatch(code, /subtract_|compare_|isEqual_/u);
});

test("la complejidad no afirma nada de un ciclo cuyo límite cambia con un puntero", () => {
    const orders = source => complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(parseSource(MEM + source).ast))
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
