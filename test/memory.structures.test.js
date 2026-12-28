import assert from "node:assert/strict";
import test from "node:test";

import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { describeMemory } from "../src/complex/memory/MemoryProgram.js";
import { findDebugStatements } from "../src/compiler/runtime/DebugStatements.js";
import { DiagramExpressionVisitor } from "../src/diagram/model/DiagramExpressionVisitor.js";
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { CLRSCorrectionPlanner } from "../src/language/corrections/index.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";
import { walkAST } from "../src/ast/visitors/walkAST.js";
import { parseSource, tryParseSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { createStructureType } from "../src/language/StructureType.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { MemoryTypeName } from "../src/standard-library/LibraryNames.js";
import { MEMORY_TYPE_SIZES } from "../src/standard-library/memory/MemoryCatalog.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { readDiagram } from "./support/DiagramReading.js";
import { createMemory } from "./support/MemoryHarness.js";
import { EMPTY, SAMPLES } from "./support/MemoryModel.js";
import { compile, diagnose, MAIN, main, MEM, run } from "./support/MemoryPrograms.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** Las estructuras de `clrs.lib.mem`: declararlas, usar sus campos y lo que ocupan. */

const NODE = "Nodo\n    clave: Entero32\n    siguiente: Puntero\n";

// Escritura -----------------------------------------------------------------------------------

/** El árbol con corchetes donde agrupa la gramática. */
function shape(node) {
    const indexes = list => list.map(index => `[${shape(index)}]`).join("");

    switch (node.type) {
        case "Identifier": return node.name;
        case "Access": return node.identifier.name + indexes(node.indexes);
        case "FieldAccess": return `⟨${shape(node.object)}⟩.${node.field.name}${indexes(node.indexes)}`;
        case "Dereference": return `*⟨${shape(node.pointer)}⟩`;
        case "GroupExpression": return `(${shape(node.expression)})`;
        case "BinaryExpression":
        case "LogicalExpression": return `{${shape(node.left)} ${node.operator} ${shape(node.right)}}`;
        case "UnaryExpression": return `${node.operator}⟨${shape(node.operand)}⟩`;
        case "FunctionCall": return `${node.identifier.name}(${node.arguments.map(shape).join(", ")})`;
        default: return String(node.value);
    }
}

test("un campo se lee de una variable, una posición, una llamada, unos paréntesis u otro campo", () => {
    const read = source => {
        const [{ type, left, right, identifiers }] = parseSource(source).ast.statements;

        return type === "ReadStatement" ? identifiers.map(shape).join(", ") : `${shape(left)} = ${shape(right)}`;
    };

    for (const [source, expected] of [
        ["x.a = y1.b.c", "⟨x⟩.a = ⟨⟨y1⟩.b⟩.c"],
        ["A[1][i].a.b[2].c = F(x, 1).a", "⟨⟨⟨A[1][i]⟩.a⟩.b[2]⟩.c = ⟨F(x, 1)⟩.a"],
        // Como en C, el punto y los corchetes van antes que `*`.
        ["*x.a = *(p + 1) - (*q).a ^ 2", "*⟨⟨x⟩.a⟩ = {*⟨({p + 1})⟩ - {⟨(*⟨q⟩)⟩.a ^ 2}}"],
        ["(*q).a = -x.a[0][1]", "⟨(*⟨q⟩)⟩.a = -⟨⟨x⟩.a[0][1]⟩"],
        ["F(G(1), (2)).a.b = 1", "⟨⟨F(G(1), (2))⟩.a⟩.b = 1"],
        ["leer x.a, (*q).b, F(1).c, A[0].d", "⟨x⟩.a, ⟨(*⟨q⟩)⟩.b, ⟨F(1)⟩.c, ⟨A[0]⟩.d"],
        // «y» y «o» son campos detrás de un punto, y operadores en lo demás.
        ["z = p.y y p.o o a y b", "z = {{⟨p⟩.y && ⟨p⟩.o} || {a && b}}"]
    ]) {
        assert.equal(read(source), expected, source);
    }

    // Una llamada sigue siendo una instrucción, y lo que da una función no se puede cambiar entero.
    assert.equal(parseSource("F(G(1).a, 2)").ast.statements[0].type, "FunctionCall");
    assert.notEqual(tryParseSource("F(1) = 2").ok, true);
});

test("una estructura es un nombre con campos debajo, fuera de las instrucciones", () => {
    const { ast } = parseSource(`${MEM}// La lista\nNodo // enlazada\n\n    clave: Entero32\n    /* el resto */\n    y: Puntero\n\nx = 1\nPunto\n    o: Real64`);

    assert.deepEqual(ast.structures.map(({ identifier, fields }) =>
        [identifier.name, ...fields.map(({ field, valueType }) => `${field.name}: ${valueType.name}`)]),
    [["Nodo", "clave: Entero32", "y: Puntero"], ["Punto", "o: Real64"]]);
    assert.deepEqual(ast.statements.map(({ type }) => type), ["Assignment"]);
    assert.deepEqual(ast.structures[0].location, { startLine: 3, startColumn: 1, endLine: 7, endColumn: 14 });

    // El depurador no se detiene en ellas.
    assert.deepEqual(findDebugStatements(ast), [{ startLine: 9, endLine: 9 }]);
});

test("declarar mal una estructura explica qué falta y dónde", () => {
    const parenthesis = name => `Si «${name}» es una función, faltan sus paréntesis: «${name}()».`;
    const alone = "«Nodo» solo no es una instrucción. Para llamar a una función faltan sus paréntesis: «Nodo()».";
    const onlyFields = "Dentro de una estructura sólo van sus campos, como «clave: Entero32». Lo demás va fuera, sin esta sangría.";

    for (const [source, message, line, column] of [
        ["Principal\n    escribir 1", parenthesis("Principal"), 1, 1],
        ["Insertar\n    x = 5", parenthesis("Insertar"), 1, 1],
        ["Insertar\n    Otra(1)", parenthesis("Insertar"), 1, 1],
        ["F()\n    Dentro\n        x = 5", parenthesis("Dentro"), 2, 5],
        ["Nodo", alone, 1, 1],
        [`${MEM}x = 1\nNodo\nx = 2`, `${alone} Para declarar una estructura faltan debajo sus campos, como «clave: Entero32».`, 3, 1],
        ["F()\n    Nodo\n        x: Entero8", "La estructura «Nodo» debe declararse en el nivel principal del archivo, sin sangría.", 2, 5],
        ["Nodo()\n    clave: Entero32", "Una estructura se declara sin paréntesis: «Nodo».", 2, 5],
        ["x: Entero8", "«x» parece un campo, y sólo se declara dentro de una estructura: el nombre de ésta solo en su línea y, debajo con sangría, sus campos.", 1, 1],
        ["Nodo\n    clave", "Falta el tipo del campo «clave», por ejemplo «clave: Entero32».", 2, 5],
        ["Nodo\n    clave:", "Después de «:» va el tipo del campo, como en «clave: Entero32», pero se encontró el final de la línea.", 2, 10],
        ["Nodo\n    clave: *Nodo", "Después de «:» va el tipo del campo, como en «clave: Puntero», pero se encontró «*».", 2, 12],
        ["Nodo\n    Entero32 clave", "El nombre de un campo va antes de su tipo: «clave: Entero32».", 2, 14],
        ["Nodo\n    clave Real64", "Entre el nombre de un campo y su tipo va «:», como en «clave: Real64».", 2, 11],
        ["Nodo\n    clave = Real64", "Entre el nombre de un campo y su tipo va «:», como en «clave: Real64».", 2, 11],
        ["Nodo\n    a: Entero8\n    b = Puntero", "Entre el nombre de un campo y su tipo va «:», como en «b: Puntero».", 3, 7],
        ["Nodo\n    x, z: Entero32", "Cada campo va en su propia línea, con su tipo, como «x: Entero32».", 2, 6],
        ["estructura Nodo\n    clave: Entero32", "Una estructura se declara sólo con su nombre: «Nodo».", 1, 1],
        ["escribir x->clave", "El campo de una estructura va después de un punto: «x.clave».", 1, 11],
        ["x->sig->clave = 5", "El campo de una estructura va después de un punto: «x.sig».", 1, 2],
        ["escribir (x + 1)->clave", "El campo de una estructura va después de un punto: «x.clave».", 1, 17],
        ["escribir x - > 5", "Después de «-» se esperaba una expresión, pero se encontró «>».", 1, 14],
        ["Nodo\n    a: Entero32[3]", "Un campo no puede ser un arreglo. Usa un «Puntero» a un bloque, que se reserva aparte.", 2, 16],
        ["Nodo\n    a: Entero32 = 5", "Un campo no lleva un valor inicial: se le asigna después de reservar la estructura.", 2, 17],
        ["Nodo\n    a: Entero8, b: Real32", "Cada campo va en su propia línea, como «clave: Entero32».", 2, 15],
        ["Nodo\n    a: Entero8\n    b = 5", onlyFields, 3, 7],
        ["Nodo\n    a: Entero8\n    escribir 5", onlyFields, 3, 5],
        ["Nodo\n    para: Entero8", "«para» es una palabra reservada de CLRS y no puede usarse como nombre.", 2, 5],
        ["F(x: Nodo)\n    retornar x", "«x» no lleva tipo: sólo lo llevan los campos de una estructura.", 1, 4],
        ["x = a.", "Después de «.» va el nombre de un campo o de un método, pero se encontró el final de la línea.", 1, 6],
        ["x = a.si", "«si» es una palabra reservada de CLRS y no puede usarse como nombre.", 1, 7],
        ["leer (a)", "Un valor se guarda en una variable, en una posición o en un campo.", 1, 8],
        ["x = 1\n(3 + 2) * 5", "Una línea que empieza con «(» no es una instrucción. Si continúa la expresión anterior, enciérrala toda entre paréntesis.", 2, 1]
    ]) {
        const [error] = tryParseSource(source).errors;

        assert.deepEqual([error.message, error.location.startLine, error.location.startColumn], [message, line, column], source);
    }
    // El punto no se propone a quien no usa la biblioteca.
    assert.equal(tryParseSource("x 5").errors[0].message, "Después de «x» se esperaba «(», «[» o «=», pero se encontró «5».");
});

// Avisos del editor ----------------------------------------------------------------------------

const messages = source => diagnose(source).map(({ message, location }) => [location.startLine, location.startColumn, message]);

test("un programa correcto con estructuras no tiene avisos, estén donde estén declaradas", () => {
    assert.deepEqual(messages(MEM + main("x = Reservar(Nodo, 2)", "x[1].clave = Tamano(Nodo) + Alineacion(Nodo) + Desplazamiento(Nodo.siguiente)",
        "*Direccion(x.clave) = (*x).clave", "x.siguiente = Direccion(x[1])", "leer x.siguiente.clave", "escribir x.siguiente[0].clave") +
        "F(Clave)\n    retornar Clave.siguiente.siguiente\n" + NODE), []);
});

test("el editor señala los campos que nunca existen y lo que nunca tiene campos", () => {
    assert.deepEqual(messages(MEM + NODE + "F(x)\n    x.clabe = x.siguiente.zeta\n    A = [1]\n    escribir A.clave, 5 .clave, x.clave[0], x.clave.clave\n    B = NULO\n    B.clave = 1\nescribir F.clave"), [
        [6, 7, "Ninguna estructura tiene el campo «clabe». ¿Quisiste escribir «clave»?"],
        [6, 27, "Ninguna estructura tiene el campo «zeta»."],
        [8, 14, "«A» es un arreglo y no tiene campos: sólo los tiene un puntero a una estructura."],
        [8, 23, "«5» es un número y no tiene campos: sólo los tiene un puntero a una estructura."],
        [8, 33, "«x.clave» es un número y no tiene posiciones."],
        [8, 45, "«x.clave» es un número y no tiene campos: sólo los tiene un puntero a una estructura."],
        [10, 5, "«B» es NULO y no tiene campos: sólo los tiene un puntero a una estructura."],
        [11, 10, "«F» es una función y no tiene campos: sólo los tiene un puntero a una estructura."]
    ]);
    // El tipo de un campo se conoce por su nombre: un número no apunta a nada, salvo que en otra estructura sí.
    assert.deepEqual(messages(MEM + NODE + "F(x)\n    retornar *x.clave + *x.siguiente"),
        [[6, 14, "«*» necesita un puntero, y «x.clave» es un número."]]);
    assert.deepEqual(messages(MEM + "Otra\n    clave: Puntero\n" + NODE + "F(x)\n    retornar *x.clave"), []);
    assert.deepEqual(messages(MEM + NODE + "Otra\n    clave: Puntero\nF(x)\n    retornar *x.clave"), []);
    // Un carácter es una cadena: se puede leer su posición, no cambiarla.
    assert.deepEqual(messages(MEM + "Letra\n    c: Caracter\nF(x)\n    x.c[0] = x.c[0]\n    leer x.c[0]"), [
        [5, 5, "«x.c» es una cadena y no tiene posiciones."], [6, 10, "«x.c» es una cadena y no tiene posiciones."]
    ]);
});

test("la longitud, como en el libro, lleva a la función", () => {
    assert.deepEqual(messages("A = [1]\npara i = 1 hasta A.longitud\n    escribir A.length"), [
        [2, 18, "La longitud se obtiene con una función: «Longitud(A)»."],
        [3, 14, "La longitud se obtiene con una función: «Longitud(A)»."]
    ]);
    assert.deepEqual(messages(`${MEM}Pila\n    longitud: Entero32\nF(p)\n    retornar p.longitud`), []);
});

test("una estructura no es un valor ni un puntero, y nada más se llama como ella", () => {
    const value = "«Nodo» es una estructura, no un valor. Para tener una se reserva, como en «nodo = Reservar(Nodo)».";
    const other = who => `«Nodo» es una estructura. ${who} necesita otro nombre`;

    assert.deepEqual(messages(MEM + NODE + "x = Nodo()\nescribir Nodo\nNodo.clave = 5\nz.siguiente = x\nw = Reservar(Nada)\nw = Reservar(nodo)"), [
        [5, 5, value], [6, 10, value],
        [7, 1, "«Nodo» es una estructura, y sus campos se usan a través de un puntero: «nodo = Reservar(Nodo)» y después «nodo.clave»."],
        [8, 1, "«z» no existe todavía. Antes de usar sus campos hay que reservarlo, como en «z = Reservar(Nodo)»."],
        [9, 14, "No hay ningún tipo ni ninguna estructura «Nada»."],
        [10, 14, "No hay ningún tipo ni ninguna estructura «nodo». ¿Quisiste escribir «Nodo»?"]
    ]);
    assert.deepEqual(messages(MEM + NODE + "Nodo = 5\nNodo(a)\n    retornar a\nF(Nodo)\n    retornar 1\nG()\n    Nodo = Reservar(Nodo)\n    retornar 1"), [
        [5, 1, `${other("La variable")}, como «nodo».`], [6, 1, `${other("La función")}.`],
        [8, 3, `${other("El parámetro")}, como «nodo».`], [11, 5, `${other("La variable")}, como «nodo».`]
    ]);
});

test("la declaración se revisa: nombres repetidos, tomados y tipos que no lo son", () => {
    const types = Object.values(MemoryTypeName).map(name => `«${name}»`);

    assert.deepEqual(messages(`${MEM}Entero32\n    a: Real32\nTamano\n    a: Real32\nA\n    b: A\n    b: entero8\n    c: Cadena\nA\n    d: Logico`), [
        [2, 1, "«Entero32» ya es un tipo de «clrs.lib.mem». La estructura necesita otro nombre."],
        [4, 1, "«Tamano» ya es una función de «clrs.lib.mem». La estructura necesita otro nombre."],
        [7, 8, "Un campo no puede ser otra estructura. Para enlazarla se guarda un puntero a ella: «b: Puntero»."],
        [8, 5, "El campo «b» está repetido en la estructura «A»."],
        [8, 8, "«entero8» no es un tipo. ¿Quisiste escribir «Entero8»?"],
        [9, 8, `«Cadena» no es un tipo. Los que hay son ${types.slice(0, -1).join(", ")} y ${types.at(-1)}.`],
        [10, 1, "La estructura «A» ya fue declarada."]
    ]);
    // Lo que no es de una biblioteca incluida queda libre.
    assert.deepEqual(messages(`${MEM}Longitud\n    a: Real32\nMap\n    Principal: Puntero`), []);
});

test("`Desplazamiento` necesita una estructura y uno de sus campos", () => {
    const expected = "«Desplazamiento» necesita una estructura y uno de sus campos, como en «Desplazamiento(Nodo.clave)».";

    assert.deepEqual(messages(MEM + NODE + "x = Reservar(Nodo)\nescribir Desplazamiento(x.clave), Desplazamiento(Nodo), Desplazamiento(), Desplazamiento(Nodo.clase), Desplazamiento(Nodo.siguiente[0])"), [
        [6, 25, expected], [6, 50, expected], [6, 57, "«Desplazamiento(campo)» recibe 1 argumento, y aquí no hay ninguno. Falta «campo»."],
        [6, 95, "La estructura «Nodo» no tiene el campo «clase». ¿Quisiste escribir «clave»?"], [6, 118, expected]
    ]);
});

test("sin la biblioteca se ofrece agregarla una vez por uso", () => {
    const sourceCode = `${NODE}F(x)\n    retornar x.siguiente.clave\n`;
    const diagnostics = diagnose(sourceCode);
    const add = "agrega «incluir \"clrs.lib.mem\"» al inicio del archivo.";

    assert.deepEqual(diagnostics.map(({ code, message }) => [code, message]), [
        ["CLRS_LIBRARY_NOT_INCLUDED", `Las estructuras son de «clrs.lib.mem». Para declarar «Nodo», ${add}`],
        ["CLRS_LIBRARY_NOT_INCLUDED", `«x.siguiente.clave» es el campo de una estructura, y es de «clrs.lib.mem». Para usarlo, ${add}`]
    ]);
    for (const correction of new CLRSCorrectionPlanner().planInequivocalCorrections({ sourceCode, diagnostics })) {
        assert.match(correction.title, /Agregar «incluir "clrs\.lib\.mem"»/u);
    }
});

// Entre archivos ---------------------------------------------------------------------------------

const FILES = {
    "/p/lib/lista.clrs": `${MEM}${NODE}Insertar(cabeza, clave)\n    x = Reservar(Nodo)\n    x.clave = clave\n    x.siguiente = cabeza\n    retornar x\n`,
    "/p/arbol.clrs": `${MEM}Nodo\n    valor: Real64\n`,
    "/p/funcion.clrs": "Nodo(x)\n    retornar x\n",
    "/p/local.clrs": "F()\n    Nodo = 5\n    retornar Nodo\n",
    "/p/ciego.clrs": `${MEM}Usar(x)\n    retornar x.dato\n`
};

test("una estructura se usa desde los archivos que la incluyen, y choca con otra igual", async () => {
    const service = new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(FILES) });
    const read = source => service.analyze(source, { sourcePath: MAIN }).diagnostics.map(({ message, location }) => [location.startLine, message]);
    const list = "incluir \"./lib/lista.clrs\"\n";

    assert.deepEqual(read(`${list}incluir "./arbol.clrs"\n`), [[2, "La estructura «Nodo» de arbol.clrs choca con la de lib/lista.clrs."]]);
    assert.deepEqual(read(`${list}incluir "./funcion.clrs"\n`), [[2, "La función «Nodo» de funcion.clrs choca con la estructura «Nodo» de lib/lista.clrs."]]);
    assert.deepEqual(read(`${list}Nodo\n    a: Real32\n`), [[2, "La estructura «Nodo» ya fue declarada en lib/lista.clrs, línea 2."]]);
    // Quien no la ve conserva sus nombres.
    assert.deepEqual(read(`${list}incluir "./local.clrs"\n`), []);
    assert.deepEqual(read(`${MEM}incluir "./ciego.clrs"\nCaja\n    dato: Real32\nescribir Usar(Reservar(Caja))`),
        [[2, "En el archivo incluido «./ciego.clrs»: El campo «dato» es de la estructura «Caja» de main.clrs, que este archivo no incluye."]]);

    // El tipo de sus campos también se conoce, y su biblioteca también se ve.
    const { output, errors } = await run(list + main("lista = Insertar(Insertar(NULO, 5), 6)", "x = Reservar(Nodo)", "x.clave = lista.siguiente.clave * 2",
        "escribir x.clave, Tamano(Nodo)", "Liberar(x)", "Liberar(lista.siguiente)", "Liberar(lista)"), { files: FILES });

    assert.deepEqual([output, errors], [["10 16"], []]);
});

// Ejecución ----------------------------------------------------------------------------------------

test("una lista y un árbol como los del libro", async () => {
    const source = MEM + main(
        "raiz = Reservar(Puntero)",
        "*raiz = NULO",
        "claves = [15, 6, 18, 3, 7, 17, 20, 2, 4, 13, 9]",
        "para i = 0 hasta 10",
        "    InsertarEnArbol(raiz, claves[i])",
        "lista = NULO",
        "lista = Recorrer(*raiz, lista)",
        "Escribir(lista)",
        "escribir (*raiz).izquierdo.derecho.clave, Altura(*raiz)",
        "lista = Invertir(lista)",
        "Escribir(lista)",
        "LiberarLista(lista)",
        "Podar(*raiz)",
        "Liberar(raiz)"
    ) + `
// Un puntero a un puntero trata igual la raíz y los demás nodos.
InsertarEnArbol(lugar, clave)
    mientras *lugar != NULO
        si clave < (*lugar).clave
            lugar = Direccion((*lugar).izquierdo)
        sino
            lugar = Direccion((*lugar).derecho)
    *lugar = ReservarEnCero(Arbol)
    (*lugar).clave = clave

Recorrer(x, lista)
    si x == NULO
        retornar lista
    nodo = Reservar(Nodo)
    nodo.siguiente = Recorrer(x.izquierdo, lista)
    nodo.clave = x.clave
    retornar Recorrer(x.derecho, nodo)

Altura(x)
    si x == NULO
        retornar -1
    izquierda = Altura(x.izquierdo)
    derecha = Altura(x.derecho)
    si izquierda > derecha
        retornar izquierda + 1
    retornar derecha + 1

Invertir(x)
    previo = NULO
    mientras x != NULO
        siguiente = x.siguiente
        x.siguiente = previo
        previo = x
        x = siguiente
    retornar previo

Escribir(x)
    texto = ""
    mientras x != NULO
        texto = texto + x.clave + " "
        x = x.siguiente
    escribir texto

LiberarLista(x)
    mientras x != NULO
        siguiente = x.siguiente
        Liberar(x)
        x = siguiente

Podar(x)
    si x != NULO
        Podar(x.izquierdo)
        Podar(x.derecho)
        Liberar(x)

Arbol
    clave: Entero32
    izquierdo: Puntero
    derecho: Puntero

` + NODE;
    const { output, errors, status } = await run(source);

    assert.deepEqual(output.map(line => line.trim()), [
        "20 18 17 15 13 9 7 6 4 3 2", "7 4", "2 3 4 6 7 9 13 15 17 18 20"
    ]);
    assert.deepEqual([errors, status], [[], 0]);
});

test("un bloque de estructuras, un campo que apunta a otro bloque y un puntero a un campo", async () => {
    const { output, errors } = await run(`${MEM}Punto\n    x: Real64\n    y: Entero16\n    o: Logico\n    letra: Caracter\nPila\n    datos: Puntero\n    tope: Natural8\n` + main(
        "p = ReservarEnCero(Punto, 3)",
        "para i = 0 hasta 2",
        "    p[i].x = i / 2",
        "    (p + i).y = i * i",
        "p[1].o = p[2].x > p[1].x y no p[0].o",
        "p[2].letra = \"ñ\"",
        "escribir p[1].x, p[2].y, p[1].o, p[2].letra + \"!\", p.x, -p[2].y ^ 2, (*(p + 1)).x",
        "pila = Reservar(Pila)",
        "pila.datos = Reservar(Puntero, 2)",
        "pila.datos[0] = p",
        "pila.datos[1] = p + 2",
        "pila.tope = 1",
        "escribir pila.datos[pila.tope].y, pila.datos[1] - pila.datos[0], pila.datos[0][1].x",
        "leer pila.tope, pila.datos[1].y",
        "escribir pila.tope, p[2].y",
        // Un puntero a un campo se usa como los demás y se guarda en otro.
        "q = Direccion(pila.datos[0].y)",
        "*q = 9",
        "pila.datos[1] = q",
        "escribir p.y, *pila.datos[1], q == Direccion(p.y), q > p, Direccion(p.x) == p, q - Direccion(p.y), q, p",
        "RellenarMemoria(q, 7, 1)",
        "CopiarMemoria(Direccion(p[1].y), q, 1)",
        "CopiarMemoria(p + 2, p + 1, 1)",
        "escribir p[2].y, p[2].x, p[2].o, CompararMemoria(p + 1, p + 2, 1), CompararMemoria(p, p + 1, 1)",
        "escribir Tamano(Punto), Tamano(p), Alineacion(Punto), Desplazamiento(Punto.y), Desplazamiento(Punto.o), Desplazamiento(Punto.letra)",
        "Liberar(pila.datos)", "Liberar(pila)", "Liberar(p)"
    ), { input: "5\n-3\n" });

    assert.deepEqual(output.map(line => line.replace(/^(?:> )+/u, "")), [
        "0.5 4 VERDAD ñ! 0 -16 0.5", "4 2 0.5", "5 -3", "9 9 VERDAD VERDAD VERDAD 0 0x1008 0x1000",
        "7 0.5 VERDAD 0 -1", "16 48 8 8 10 12"
    ]);
    assert.deepEqual(errors, []);
});

test("cada error con campos dice qué pasó", async () => {
    const declarations = `${NODE}Otra\n    dato: Real64\nLeer(x)\n    escribir x.clave\nVer(p)\n    escribir *p\n`;
    const zeros = "x = ReservarEnCero(Nodo, 3)";
    const empty = "«ReservarEnCero» da un bloque lleno de ceros.";
    const whole = (text, field) => `«${text}» es una estructura «Nodo» entera. Se usa campo a campo, como en «${field}», y se copia con «CopiarMemoria».`;
    const cases = [
        [["Leer(NULO)"], "«x» vale NULO: no apunta a ninguna estructura, y no tiene el campo «clave»."],
        [["Leer([1])"], "«x» es un arreglo y no tiene campos: sólo los tiene un puntero a una estructura."],
        [["Leer(Reservar(Entero32))"], "«x» apunta a un elemento de «Entero32», que no tiene campos."],
        [["Leer(Reservar(Puntero))"], "«x» apunta a un puntero, no a una estructura. El campo de aquello a lo que lleva es «(*x).clave»."],
        [["Leer(ReservarEnCero(Otra))"], "«x» apunta a una estructura «Otra», que no tiene el campo «clave». Tiene «dato»."],
        [["Leer(Reservar(Nodo))"], `«x.clave» no tiene ningún valor todavía. ${empty}`],
        [["x = Reservar(Nodo, 3)", "escribir x[2].clave"], `«x[2].clave» no tiene ningún valor todavía. Es del elemento 2 de su bloque. ${empty}`],
        [[zeros, "escribir x[3].clave"], "El índice 3 está fuera del bloque «x», que tiene 3 elementos: del 0 al 2."],
        [[zeros, "escribir (x + 3).clave"], "«(x + 3).clave» está fuera del bloque, que tiene 3 elementos: del 0 al 2. «x + 3» apunta justo después del último."],
        [[zeros, "Liberar(x)", "x.clave = 1"], "«x» apunta a un bloque que se liberó en la línea 13. Se había reservado en la línea 12."],
        [[zeros, "x.clave = 3.5"], "«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3.5. Para quitar los decimales usa «Piso»."],
        [[zeros, "x.siguiente = 5"], "«Puntero» guarda un puntero o NULO, y recibió 5."],
        [[zeros, "escribir x.siguiente.clave"], "«x.siguiente» vale NULO: no apunta a ninguna estructura, y no tiene el campo «clave»."],
        [[zeros, "z = x[1]"], whole("x[1]", "x[1].clave")],
        [[zeros, "Ver(x)"], whole("*p", "p.clave")],
        [[zeros, "*(x + 1) = 5"], whole("*(x + 1)", "(x + 1).clave")],
        [[zeros, "RellenarMemoria(x, 0, 2)"], "«RellenarMemoria» trabaja con un solo valor, y cada «Nodo» tiene «clave» y «siguiente». Recorre el bloque y usa el campo que necesites."],
        [["x = Reservar(Nodo, 2)", "x[0].clave = 1", "escribir CompararMemoria(x, x, 1)"], `«CompararMemoria» llegó a un campo sin valor: «siguiente», del elemento 0 de su bloque. ${empty}`],
        [[zeros, "Liberar(Direccion(x.clave))"], "«Liberar» necesita el comienzo del bloque, y recibió un puntero a su campo «clave»."],
        [[zeros, "p = Direccion(x.clave) + 2"], "El puntero apunta sólo al campo «clave»: no llega a los demás."],
        [[zeros, "Ver(Direccion(x.clave) + 1)"], "«*p» está fuera del campo «clave». «p» apunta justo después de él."],
        [[zeros, "p = Direccion(x.clave)", "Liberar(x)", "Ver(p)"], "«p» apunta a un bloque que se liberó en la línea 14. Se había reservado en la línea 12."],
        [[zeros, "escribir Direccion(x.siguiente) - x"], "Los dos punteros no recorren los mismos elementos: al menos uno apunta a un campo."],
        [["f = Desplazamiento", "escribir f(1)"], "«Desplazamiento» necesita una estructura y uno de sus campos, como en «Desplazamiento(Nodo.clave)»."]
    ];
    const results = await Promise.all(cases.map(([lines]) => run(MEM + declarations + main(...lines))));

    results.forEach(({ status, errors }, index) => {
        assert.deepEqual([errors[1]?.trim(), status], [cases[index][1], 70], cases[index][0].join("; "));
    });
});

test("el campo de un elemento se usa sin crear un puntero, y comprueba lo mismo y por el mismo orden", async () => {
    const declarations = `${NODE}Otra\n    otro: Entero32\nAvisar()\n    escribir "valor"\n    retornar 5\n` +
        "Soltar(p)\n    Liberar(p)\n    retornar 1\n";
    const zeros = "x = ReservarEnCero(Nodo, 3)";
    const owned = "d = ReservarConPropiedad(Nodo, 2)";
    const own = compile(MEM + declarations + main(zeros, "x[1].clave = x[0].clave + 1", "x[Avisar() - 4].clave = 2"));

    assert.match(own, /writeElementField_\w+\([^;]+, "clave", readElementField_\w+\([^;]+\) \+ 1, "x\[1\]"\);/u);
    // Una posición que llama a algo se calcula una sola vez: aparece al declararla y al llamarla.
    assert.equal(own.split(`${Buffer.from("Avisar").toString("hex")}()`).length, 3);

    /** Lo que llega a escribir y el error con el que termina, si lo hay. */
    const cases = [
        // La posición se comprueba antes de calcular el valor; el campo y el préstamo, después.
        [[zeros, "x[3].clave = Avisar()"], [], "El índice 3 está fuera del bloque «x», que tiene 3 elementos: del 0 al 2."],
        [[zeros, "x[1 / 2].clave = Avisar()"], [], "El índice de «x» debe ser un número entero, y es 0.5."],
        [[owned, "s = Transferir(d)", "d[1].clave = Avisar()"], [], "«d» ya no tiene su bloque: se transfirió en la línea 15."],
        [[zeros, "x[1].otro = Avisar()"], ["valor"], "«x[1]» apunta a una estructura «Nodo», que no tiene el campo «otro». Tiene «clave» y «siguiente»."],
        [[owned, "p = Prestar(d)", "d[1].clave = Avisar()"], ["valor"], "«d[1]» está prestado para leer desde la línea 15. Mientras dure ese préstamo no se puede cambiar, transferir ni liberar."],
        [[owned, "p = PrestarMutable(d)", "p[1].clave = Avisar()", "escribir p[1].clave, d[1].clave"], ["valor"], "«d[1]» está prestado para escribir desde la línea 15. Mientras dure ese préstamo no se puede usar de otra forma."],
        // Calcular el valor puede liberar el bloque.
        [[zeros, "x[1].clave = Soltar(x)"], [], "«x[1]» apunta a un bloque que se liberó en la línea 11. Se había reservado en la línea 14."],
        // El elemento de una referencia débil ya no lo es: al llegar a él se comprobó que existía.
        [["s = ReservarCompartido(Nodo, 2)", "r = ReferenciaDebil(s)", "r[1].clave = Soltar(Transferir(s))"], [], "«r[1]» apunta a un bloque que se liberó en la línea 11. Se había reservado en la línea 14."],
        [["s = ReservarCompartido(Nodo, 2)", "r = ReferenciaDebil(s)", "p = Direccion(r[1].clave)"], [], "«r[1]» tiene la propiedad de su bloque, y no da punteros a sus elementos, que podrían usarse después de liberarlo. Usa «r[1].clave» directamente."],
        // En un arreglo o un bloque de punteros, el elemento es el puntero que hay guardado.
        [[zeros, "A = [NULO, x]", "A[1].clave = 7", "escribir x.clave", "A[0].clave = Avisar()"], ["7", "valor"], "«A[0]» vale NULO: no apunta a ninguna estructura, y no tiene el campo «clave»."],
        [["v = Reservar(Puntero, 2)", "v[0] = Reservar(Nodo)", "v[0].clave = 3", "escribir v[0].clave", "v[1].clave = Avisar()"], ["3"], "«v[1]» no tiene ningún valor todavía. «ReservarEnCero» da un bloque lleno de ceros."],
        [["v = ReservarEnCero(Entero32, 3)", "v[1].clave = Avisar()"], ["valor"], "«v[1]» es un número y no tiene campos: sólo los tiene un puntero a una estructura."],
        [["i = 0", zeros, "x[i + 1].clave = i + 8", "x[i].siguiente = x + 1", "escribir x[1].clave, x[i].siguiente.clave, x[2 - i].clave", "Liberar(x)"], ["8 8 0"], undefined]
    ];
    const results = await Promise.all(cases.map(([lines]) => run(MEM + declarations + main(...lines))));

    results.forEach(({ output, errors, status }, index) => {
        const [lines, expected, message] = cases[index];

        assert.deepEqual([output, status === 0 ? undefined : errors[1]?.trim()], [expected, message], lines.join("; "));
    });
});

// Memoria --------------------------------------------------------------------------------------------

const KEYS = Object.keys(MemoryTypeName);

/** Los desplazamientos de C, buscados de la forma más simple: el primer byte libre que sirve. */
function layOut(sizes) {
    const used = [];
    const offsets = sizes.map(size => {
        let offset = used.length;

        while (offset % size !== 0) { offset += 1; }
        while (used.length < offset + size) { used.push(true); }

        return offset;
    });
    let size = used.length;

    while (size % Math.max(...sizes) !== 0) { size += 1; }

    return { offsets, size };
}

test("los campos se colocan como en C, y el editor los mide igual que el programa", () => {
    const { types } = createMemory();
    const random = createRandom(11);

    for (const key of KEYS) { assert.equal(MEMORY_TYPE_SIZES[MemoryTypeName[key]], types[key].size, key); }
    for (let count = 0; count < 300; count += 1) {
        const keys = Array.from({ length: Math.ceil(random() * 7) }, () => pick(random, KEYS));
        const { size, alignment, parts } = createStructureType("A", keys.map((key, index) => [`c${index}`, types[key]]));
        const expected = layOut(keys.map(key => types[key].size));

        assert.deepEqual([parts.map(({ offset }) => offset), size], [expected.offsets, expected.size], keys.join());
        assert.equal(alignment, Math.max(...keys.map(key => types[key].size)));
    }
});

/** Bloques de estructuras al azar frente a arreglos normales de valores. `CLRS_MEMORY_SEED` elige otra semilla. */
test("los bloques de estructuras coinciden con un modelo sencillo en operaciones al azar", () => {
    const first = Number(process.env.CLRS_MEMORY_SEED ?? 1);

    for (let seed = first; seed < first + 12; seed += 1) { contrast(createRandom(seed), `semilla ${seed}`); }
});

function contrast(random, context) {
    const { memory, types } = createMemory();
    const structures = Array.from({ length: 3 }, (_, number) => {
        const keys = Array.from({ length: Math.ceil(random() * 5) }, () => pick(random, KEYS));

        return { keys, ...layOut(keys.map(key => types[key].size)), type: createStructureType(`E${number}`, keys.map((key, index) => [`c${index}`, types[key]])) };
    });
    const blocks = [];
    const integer = limit => Math.floor(random() * limit);
    const live = () => blocks.filter(({ isReleased }) => !isReleased);
    const isEqual = (left, right) => left === right || (left?.isMemoryPointer && right?.isMemoryPointer && memory.isSame(left, right));
    const valueFor = key => key !== "POINTER" ? SAMPLES[key](random)
        : random() < 0.3 ? null : pick(random, [
            () => pick(random, blocks).pointer,
            () => { const { pointer, items } = pick(random, live()); return memory.move(pointer, integer(items.length)); },
            // Un puntero a un campo también cabe en un campo.
            () => { const { pointer, items, structure } = pick(random, live()); return memory.pointToField(memory.move(pointer, integer(items.length)), `c${integer(structure.keys.length)}`, "p"); }
        ])();
    /** Lee un campo por el camino que toque: el elemento, o un puntero al campo. */
    const read = ({ pointer }, element, field) => random() < 0.5
        ? memory.readField(memory.move(pointer, element), `c${field}`, "p")
        : memory.read(memory.pointToField(memory.move(pointer, element), `c${field}`, "p"), 0, "q");
    const check = (block, element, field) => {
        const expected = block.items[element][field];

        if (expected === EMPTY) { assert.throws(() => read(block, element, field), /ningún valor todavía/u, context); }
        else { assert.ok(isEqual(read(block, element, field), expected), context); }
    };
    const add = (structure, pointer, items) => blocks.push({ structure, pointer, items, isReleased: false });

    for (let step = 0; step < 500; step += 1) {
        const action = random();
        const block = live().length > 0 ? pick(random, live()) : null;

        if (block === null || action < 0.08) {
            const structure = pick(random, structures);
            const count = Math.ceil(random() * 9);
            const isZeroed = random() < 0.3;
            const zeros = { BOOLEAN: false, CHARACTER: "\0", POINTER: null };
            const pointer = memory.reserve(structure.type, count, { isZeroed });

            add(structure, pointer, Array.from({ length: count }, () => structure.keys.map(key => !isZeroed ? EMPTY : key in zeros ? zeros[key] : 0)));
        } else if (action < 0.12) {
            memory.release(block.pointer);
            block.isReleased = true;
        } else if (action < 0.18) {
            const count = Math.ceil(random() * 12);
            const pointer = memory.resize(block.pointer, count);

            block.isReleased = true;
            add(block.structure, pointer, Array.from({ length: count }, (_, index) => block.items[index]?.slice() ?? block.structure.keys.map(() => EMPTY)));
        } else if (action < 0.34) {
            const source = random() < 0.5 ? block : pick(random, live().filter(({ structure }) => structure === block.structure));
            const [to, from] = [integer(block.items.length), integer(source.items.length)];
            const count = integer(Math.min(block.items.length - to, source.items.length - from) + 1);
            const overlaps = source === block && Math.abs(to - from) < count;
            const [target, origin] = [memory.move(block.pointer, to), memory.move(source.pointer, from)];
            const copied = source.items.slice(from, from + count).map(item => item.slice());

            if (overlaps) { assert.throws(() => memory.copy(target, origin, count), /zonas que se pisan/u, context); }
            memory.copy(target, origin, count, { allowsOverlap: overlaps });
            block.items.splice(to, count, ...copied);
            if (!overlaps && copied.flat().every(item => item !== EMPTY && !Number.isNaN(item))) {
                assert.equal(memory.compare(target, origin, count), 0, context);
            }
        } else {
            const element = integer(block.items.length);
            const field = integer(block.structure.keys.length);
            const place = memory.move(block.pointer, element);
            const address = block.pointer.address + element * block.structure.size + block.structure.offsets[field];

            assert.equal(memory.pointToField(place, `c${field}`, "p").address, address, context);
            if (random() < 0.7) {
                const value = valueFor(block.structure.keys[field]);

                if (random() < 0.5) { memory.writeField(place, `c${field}`, value, "p"); }
                else { memory.write(memory.pointToField(place, `c${field}`, "p"), 0, value, "q"); }
                block.items[element][field] = value;
            }
            // Escribir un campo no toca los de al lado.
            for (let near = Math.max(0, field - 1); near < Math.min(block.structure.keys.length, field + 2); near += 1) { check(block, element, near); }
        }

        const stale = blocks.find(({ isReleased }) => isReleased);

        if (stale) { assert.throws(() => memory.readField(stale.pointer, "c0", "p"), /se liberó en|de antes de/u, context); }
    }
    for (const block of live()) {
        block.items.forEach((fields, element) => fields.forEach((_, field) => check(block, element, field)));
    }
}

/** Listas y árboles en CLRS frente a arreglos y conjuntos de JavaScript. */
test("un árbol de búsqueda con inserciones y borrados al azar queda siempre ordenado", async () => {
    const random = createRandom(Number(process.env.CLRS_MEMORY_SEED ?? 5));
    const operations = Array.from({ length: 250 }, () => [random() < 0.6 ? 1 : 0, Math.floor(random() * 60)]);
    const expected = [];
    const keys = new Set();

    for (const [inserts, key] of operations) {
        if (inserts) { keys.add(key); } else { keys.delete(key); }
        expected.push([...keys].sort((left, right) => left - right).join(","));
    }

    const { output, errors } = await run(`${MEM}Arbol\n    raiz: Puntero\n    y: Natural16\nHoja\n    clave: Natural8\n    izquierda: Puntero\n    derecha: Puntero\n` + `
Buscar(lugar, clave)
    mientras *lugar != NULO y (*lugar).clave != clave
        si clave < (*lugar).clave
            lugar = Direccion((*lugar).izquierda)
        sino
            lugar = Direccion((*lugar).derecha)
    retornar lugar

Quitar(lugar)
    viejo = *lugar
    si viejo.izquierda == NULO
        *lugar = viejo.derecha
    sino si viejo.derecha == NULO
        *lugar = viejo.izquierda
    sino
        minimo = Direccion(viejo.derecha)
        mientras (*minimo).izquierda != NULO
            minimo = Direccion((*minimo).izquierda)
        nodo = *minimo
        *minimo = nodo.derecha
        nodo.izquierda = viejo.izquierda
        nodo.derecha = viejo.derecha
        *lugar = nodo
    Liberar(viejo)

Texto(x)
    si x == NULO
        retornar ""
    antes = Texto(x.izquierda)
    despues = Texto(x.derecha)
    si antes != ""
        antes = antes + ","
    si despues != ""
        despues = "," + despues
    retornar antes + x.clave + despues

` + main(
        "arbol = ReservarEnCero(Arbol)",
        `operaciones = ${JSON.stringify(operations)}`,
        `para i = 0 hasta ${operations.length - 1}`,
        "    lugar = Buscar(Direccion(arbol.raiz), operaciones[i][1])",
        "    si operaciones[i][0] == 1 y *lugar == NULO",
        "        *lugar = ReservarEnCero(Hoja)",
        "        (*lugar).clave = operaciones[i][1]",
        "        arbol.y = arbol.y + 1",
        "    sino si operaciones[i][0] == 0 y *lugar != NULO",
        "        Quitar(lugar)",
        "        arbol.y = arbol.y - 1",
        "    escribir \"[\" + Texto(arbol.raiz) + \"]\", arbol.y, MemoriaEnUso()"
    ));

    assert.match(errors[0], /Quedó memoria sin liberar/u);
    output.forEach((line, index) => {
        const count = expected[index] === "" ? 0 : expected[index].split(",").length;

        // Cada hoja ocupa 24 bytes, y el árbol, 16.
        assert.equal(line, `[${expected[index]}] ${count} ${16 + count * 24}`, `operación ${index}`);
    });
    assert.equal(output.length, operations.length);
});

// Editor -----------------------------------------------------------------------------------------------

const EDITED = `${MEM}${NODE}Punto\n    clave: Real64\n    y: Logico\nF(clave)\n    x = Reservar(Nodo)\n    x.clave = clave\n    x.siguiente.y = clave > 2 y x.otro\n`;
const snapshotOf = sourceCode => ({ ok: true, sourceCode, semanticModel: new LanguageDiagnosticsService().analyze(sourceCode).semanticModel });

test("los colores distinguen una estructura, un campo y una variable con el mismo nombre", () => {
    const tokens = new SemanticTokenService().getDocumentTokens({ sourceCode: EDITED })
        .map(({ name, type, modifiers, location }) => `${location.startLine} ${name} ${type}${modifiers.includes("declaration") ? "+" : ""}`);

    assert.deepEqual(tokens, [
        "2 Nodo struct+", "3 clave property+", "3 Entero32 type", "4 siguiente property+", "4 Puntero type",
        "5 Punto struct+", "6 clave property+", "6 Real64 type", "7 y property+", "7 Logico type",
        "8 F function+", "8 clave parameter+", "9 x variable+", "9 Reservar function", "9 Nodo struct",
        "10 x variable", "10 clave property", "10 clave parameter",
        "11 x variable", "11 siguiente property", "11 y property", "11 clave parameter", "11 x variable", "11 otro property"
    ]);
});

test("la ayuda describe la estructura, el campo y de quién es", () => {
    const service = new LanguageIntelligenceService();
    const hover = (line, column) => {
        const found = service.getHover({ sourceCode: EDITED, snapshot: null, position: { line, column } });

        return found === null ? null : [found.signature, found.documentation];
    };

    for (const [line, column] of [[2, 2], [9, 19]]) {
        assert.deepEqual(hover(line, column), ["Nodo\n    clave: Entero32\n    siguiente: Puntero", "Estructura. Cada una ocupa 16 bytes. Definición: línea 2."]);
    }
    assert.deepEqual(hover(11, 8), ["siguiente: Puntero", "Campo de Nodo. Definición: línea 4."]);
    // De dos estructuras con ese campo, la que tiene esa variable.
    assert.deepEqual(hover(10, 8), ["clave: Entero32", "Campo de Nodo. Definición: línea 3."]);
    assert.deepEqual(hover(10, 16), ["parámetro clave", "Parámetro de F. Definición: línea 8."]);
    // Un campo que no existe no es la variable ni la función con ese nombre.
    assert.equal(hover(11, 35), null);
    assert.equal(hover(11, 17)[0], "y: Logico");
    assert.equal(hover(11, 31)[0], "y");
});

test("tras el punto se sugieren campos, y las estructuras sólo donde cabe un tipo", () => {
    const service = new LanguageIntelligenceService();
    const suggest = line => {
        const sourceCode = `${EDITED}${line}`;
        const lines = sourceCode.split("\n");

        return service.getCompletions({ sourceCode, snapshot: null, position: { line: lines.length, column: lines.at(-1).length + 1 } });
    };
    const labels = line => suggest(line).map(({ label }) => label);
    const types = Object.values(MemoryTypeName);

    assert.deepEqual(suggest("x.").map(({ label, kind, detail }) => `${label} ${kind} ${detail}`), [
        "clave field campo de Nodo, Punto", "siguiente field campo de Nodo", "y field campo de Punto"
    ]);
    assert.deepEqual(labels("x.cl"), ["clave", "siguiente", "y"]);
    assert.deepEqual(labels("z = Desplazamiento(Punto."), ["clave", "y"]);
    assert.deepEqual(labels("z = Desplazamiento("), ["Nodo", "Punto"]);
    assert.deepEqual(labels("z = 3."), []);
    assert.deepEqual(new Set(labels("z = Reservar(")), new Set([...types, "Nodo", "Punto"]));
    assert.deepEqual(new Set(labels("Otra\n    a: ")), new Set(types));
    assert.equal(labels("z = ").includes("Nodo"), false);

    // De un archivo incluido, con su nombre.
    const reader = { resolver: new MemorySourceResolver(FILES) };
    const { reading } = new LanguageIntelligenceService({ sourceResolver: reader.resolver }).reader.read({
        sourceCode: "incluir \"./lib/lista.clrs\"\nx.", snapshot: { sourceCode: "", sourcePath: MAIN }
    });

    assert.deepEqual(reading.structures.flatMap(({ fields }) => fields).filter(({ name }) => name === "clave").map(({ owner }) => [owner.name, owner.file]), [["Nodo", "lib/lista.clrs"]]);
});

test("el esquema muestra los campos dentro de la estructura, que se puede renombrar", () => {
    const snapshot = snapshotOf(`${MEM}${NODE}${main("x = Reservar(Nodo)", "x.clave = Desplazamiento(Nodo.clave)")}`);
    const index = getSemanticNavigationIndex(snapshot);

    assert.deepEqual(index.documentSymbols.map(({ name, kind, detail, location, children }) =>
        [name, kind, detail, location.startLine, location.endLine, ...children.map(child => `${child.name}: ${child.detail}`)]), [
        ["Nodo", "structure", "estructura", 2, 4, "clave: Entero32", "siguiente: Puntero"],
        ["Principal", "function", "()", 5, 7, "x: variable implícita"]
    ]);
    assert.equal(index.getDefinitionAt({ line: 6, column: 19 }).location.startLine, 2);
    // Un campo no es la variable que se llame igual.
    assert.equal(index.getDefinitionAt({ line: 7, column: 9 }), null);

    const service = new RenameService();
    const plan = service.planRename({ snapshot, position: { line: 2, column: 1 }, newName: "Celda" });

    assert.deepEqual(plan.edits.map(({ location }) => [location.startLine, location.startColumn]), [[2, 1], [6, 18], [7, 30]]);
    for (const newName of ["Principal", "Real64", "x"]) {
        assert.throws(() => service.planRename({ snapshot, position: { line: 2, column: 1 }, newName }), new RegExp(`«${newName}»`, "u"));
    }
    assert.throws(() => service.planRename({ snapshot, position: { line: 6, column: 5 }, newName: "Nodo" }), /«Nodo»/u);
});

test("el formato alinea los campos y no separa el punto", () => {
    const source = `${MEM}Nodo\n  clave :Entero32\n  // el resto\n  y:Puntero\nF( x )\n  x . clave=x . y+1\n  x.y [0]=- x.o\n  ( * p ) . o = x.o*2 y x.y [ 1 ] . a\n`;
    const expected = `${MEM}Nodo\n    clave: Entero32\n    // el resto\n    y: Puntero\nF(x)\n    x.clave = x.y + 1\n    x.y[0] = -x.o\n    (*p).o = x.o * 2 y x.y[1].a\n`;
    const format = text => new CLRSFormatter().format(text, { ast: parseSource(text).ast });

    assert.equal(format(source), expected);
    assert.equal(format(expected), expected);
});

// Lo demás ------------------------------------------------------------------------------------------------

test("sin campos el JavaScript no cambia, y un campo numérico se opera como un número", () => {
    const body = "F(a)\n    retornar a\n" + main("escribir F(1)");
    const code = compile(MEM + NODE + "F(x, q)\n    retornar x.clave - 1 < x.clave + 2 y x.siguiente == q\n" + main("escribir 1"));
    const own = code.slice(code.indexOf("// MEMORY"));

    assert.doesNotMatch(compile(body), /readField|defineStructure/u);
    assert.doesNotMatch(own, /subtract_|add_|compare_/u);
    assert.match(own, /isEqual_/u);
    // Una estructura se define antes que nada, con su nombre protegido.
    assert.match(own, /const \$clrs\$0\$s\$4e6f646f = defineStructure_\w+\("Nodo", \[\["clave", Entero32\], \["siguiente", Puntero\]\]\);/u);
});

test("la complejidad sólo depende de los campos que influyen en ella", () => {
    const source = `${MEM}${NODE}F(x)\n    mientras x != NULO\n        x = x.siguiente\nG(x, A)\n    leer x.clave\n    para i = 1 hasta A[0]\n        escribir i\nH(n)\n    para i = 1 hasta n\n        escribir i\nK(x, n)\n    x.clave = 5\n    para i = 1 hasta n\n        escribir i\n`;
    const { functions } = complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(parseSource(source).ast));

    assert.deepEqual(functions.map(({ name, best, worst }) => [name, best.conclusion?.notation, worst.conclusion?.notation]), [
        ["F", "No determinado", "No determinado"], ["G", "Θ(1)", "No determinado"],
        ["H", "Θ(n)", "Θ(n)"], ["K", "Θ(n)", "Θ(n)"]
    ]);

    // Lo que se calcula para llegar al campo también cuenta, una vez.
    const program = describeMemory(parseSource(`${MEM}Nodo\n    a: Puntero\n    b: Entero32\nF(n)\n    retornar n\nG(n)\n    retornar n\nz = F(1).a[G(2)].b`).ast);
    const calls = [];

    walkAST(program.statements.at(-1), ({ type, identifier }) => { if (type === "FunctionCall") { calls.push(identifier.name); } });
    assert.deepEqual(calls, ["F", "G"]);
});

test("el diagrama muestra los campos y la estructura, y ninguna otra edición la cambia", () => {
    const sourceCode = `${MEM}${NODE}F(x)\n    (*x).clave = x.siguiente[0].clave\n    leer x.clave\n${main("escribir 1")}`;
    const labels = getDiagramNodes(readDiagram(sourceCode)).map(({ label }) => label);

    assert.deepEqual(labels.slice(0, 3), ["F(x)", "(*x).clave = x.siguiente[0].clave", "Entrada x.clave"]);
    assert.equal(labels.filter(label => /Nodo|Entero32/u.test(label)).length, 1);

    const { left } = parseSource("A[1].b.c[2][3].d = 1").ast.statements[0];

    assert.equal(new DiagramExpressionVisitor().visit(left), "A[1].b.c[2][3].d");

    const service = new DiagramSourceEditService();
    const create = identifier => service.plan({
        sourceCode, wholeDocument: true, documentVersion: 1, expectedDocumentVersion: 1,
        intent: {
            schemaVersion: 1, operation: "create-function", identityId: "document:functions", figure: "function-declaration",
            values: { identifier, parameters: "" }
        }
    });

    assert.throws(() => create("Nodo"), /«Nodo» es una estructura\. La función necesita otro nombre\./u);
});
