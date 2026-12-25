import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { readRequirementComments } from "../src/requirements/RequirementCommentReader.js";
import { parseRequirementId, REQUIREMENT_LABELS, suggestLabel } from "../src/requirements/RequirementLabels.js";
import { getRequirementTokens, REQUIREMENT_TOKEN_TYPES } from "../src/requirements/RequirementTokens.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";

const HEADER = "#id RF-001\n#requisito Ordenar\n#descripcion Ordena A.\n";

const NOTHING = { requirements: [], projects: [], links: [], warnings: [], marks: [] };

/** El comentario que forman las líneas, como lo escribe el usuario. */
function comment(body) {
    return `/*\n${body}\n*/\n`;
}

/** La fuente con lo que señala cada aviso, para no depender de columnas. */
function warningsOf(source) {
    const lines = source.split(/\r\n?|\n/u);

    return readRequirementComments(source).warnings.map(({ code, location }) => {
        assert.equal(location.startLine, location.endLine);

        return [
            code.replace("CLRS_REQUIREMENT_", ""),
            lines[location.startLine - 1].slice(location.startColumn - 1, location.endColumn)
        ];
    });
}

function requirementOf(source) {
    const { requirements } = readRequirementComments(source);

    assert.equal(requirements.length, 1);
    return requirements[0];
}

const plain = value => value.map(block => block.kind === "list" ? block.items : block.text);
const tablesOf = source => requirementOf(source).tables.map(({ title, columns, rows }) => ({
    title, columns: columns.join("|"), rows: rows.map(({ attribute, value }) => [attribute, ...plain(value)])
}));

const EXAMPLE = [
    "#id RF-001",
    "#requisito Ordenar una secuencia",
    "#descripcion",
    "    El programa debe ordenar los enteros del arreglo",
    "    de menor a mayor, conservando sus repeticiones.",
    "",
    "#titulo Gestión",
    "#cabecera Campo:Dato",
    "    #version 1.0",
    "    #prioridad Alta",
    "",
    "#titulo Trazabilidad",
    "    #dependencias",
    "        - RNF-001",
    "        - RF-002 por el formato de entrada",
    "",
    "#titulo Verificación",
    "    #metodo Prueba funcional",
    "    #criterio Para [3, 1, 3, 2] se obtiene [1, 2, 3, 3].",
    "    #criterio Para [] se obtiene [].",
    "",
    "#titulo Material de apoyo",
    "    #extra Ejercicios",
    "        - Ordenar en orden inverso.",
    "        - Repetir con valores negativos."
];

test("un requisito completo se convierte en su ficha", () => {
    const source = `x = 1\n${comment(EXAMPLE.join("\n"))}Ordenar(A)\n    retornar A\n`;
    const requirement = requirementOf(source);

    assert.deepEqual(warningsOf(source), []);
    assert.deepEqual(requirement.id, { text: "RF-001", prefix: "RF", number: 1, type: "Funcional" });
    assert.equal(requirement.name, "Ordenar una secuencia");
    assert.deepEqual(requirement.description, [{
        kind: "paragraph",
        text: "El programa debe ordenar los enteros del arreglo de menor a mayor, conservando sus repeticiones."
    }]);
    assert.deepEqual(requirement.location, { startLine: 3, startColumn: 1, endLine: 3, endColumn: 10 });
    assert.deepEqual(requirement.dependencies.map(({ id }) => id), ["RNF-001", "RF-002"]);
    assert.deepEqual(tablesOf(source), [
        { title: "Gestión", columns: "Campo|Dato", rows: [["Versión", "1.0"], ["Prioridad", "Alta"]] },
        {
            title: "Trazabilidad",
            columns: "Atributo|Valor",
            rows: [["Dependencias", ["RNF-001", "RF-002 por el formato de entrada"]]]
        },
        {
            title: "Verificación",
            columns: "Atributo|Valor",
            rows: [
                ["Método de verificación", "Prueba funcional"],
                ["CA-01", "Para [3, 1, 3, 2] se obtiene [1, 2, 3, 3]."],
                ["CA-02", "Para [] se obtiene []."]
            ]
        },
        {
            title: "Material de apoyo",
            columns: "Atributo|Valor",
            rows: [["Ejercicios", ["Ordenar en orden inverso.", "Repetir con valores negativos."]]]
        }
    ]);
    // Es un comentario más: el programa que lo contiene sigue siendo válido.
    assert.equal(parseSource(source).ast.statements.length, 2);
});

test("la ficha no depende del estilo del comentario", () => {
    const expected = readRequirementComments(comment(EXAMPLE.join("\n"))).requirements[0];
    const content = ({ id, name, description, tables, dependencies }) => JSON.stringify([
        id, name, description, dependencies.map(item => item.id),
        tables.map(({ title, columns, rows }) => [title, columns, rows.map(row => [row.attribute, row.value])])
    ]);
    const styles = {
        "asteriscos al margen": `/**\n${EXAMPLE.map(line => ` * ${line}`.trimEnd()).join("\n")}\n */`,
        "asteriscos y tabuladores": `/*\n${EXAMPLE.map(line => ` * ${line.replaceAll("    ", "\t")}`).join("\n")}\n **/`,
        "tabuladores": comment(EXAMPLE.map(line => line.replaceAll("    ", "\t")).join("\n")),
        "dentro de una función": `Ordenar(A)\n    /*\n${EXAMPLE.map(line => `    ${line}`).join("\n")}\n    */\n`,
        "sangría de dos espacios": comment(EXAMPLE.map(line => line.replaceAll("    ", "  ")).join("\n")),
        "contenido junto a la apertura": `/* ${EXAMPLE.join("\n")} */`,
        "contenido alineado con la apertura": `/* ${EXAMPLE.join("\n   ")} */`,
        "contenido con una sangría de cuatro": `/* ${EXAMPLE.join("\n    ")} */`,
        "saltos de Windows": comment(EXAMPLE.join("\n")).replaceAll("\n", "\r\n")
    };

    for (const [style, source] of Object.entries(styles)) {
        assert.deepEqual(warningsOf(source), [], style);
        assert.equal(content(requirementOf(source)), content(expected), style);
    }
});

test("la sangría abre y cierra cada fila y cada sección", () => {
    const source = comment(`${HEADER}#titulo uno
  #estado Propuesto
  #fuente
      Primera línea
    segunda línea.

      Otro párrafo:
      - Un elemento
        que continúa
      - Otro
      y un cierre.
#riesgo Bajo
#titulo dos
        #estado
#titulo tres
    #entradas - A
        - B`);

    // La fila sin sección va a la tabla general; una vacía se omite, y con
    // ella su sección.
    assert.deepEqual(tablesOf(source), [
        { title: null, columns: "Atributo|Valor", rows: [["Riesgo", "Bajo"]] },
        {
            title: "uno",
            columns: "Atributo|Valor",
            rows: [
                ["Estado", "Propuesto"],
                ["Fuente", "Primera línea segunda línea.", "Otro párrafo:", ["Un elemento que continúa", "Otro"], "y un cierre."]
            ]
        },
        { title: "tres", columns: "Atributo|Valor", rows: [["Entradas", ["A", "B"]]] }
    ]);
    assert.deepEqual(warningsOf(source), [["REPEATED_LABEL", "#estado"]]);
});

test("todas las filas pueden ir en una sola tabla, con sus encabezados", () => {
    const source = comment(`${HEADER}#cabecera dato:contenido\n#estado Propuesto\n#criterio Uno\n#extra Hola:\n    Mundo\n#criterio Dos`);

    assert.deepEqual(warningsOf(source), []);
    assert.deepEqual(tablesOf(source), [{
        title: null,
        columns: "Dato|Contenido",
        rows: [["Estado", "Propuesto"], ["CA-01", "Uno"], ["Hola", "Mundo"], ["CA-02", "Dos"]]
    }]);
});

test("el título de una sección es libre y se muestra como se escribe", () => {
    const titles = ["gestion", "GESTIÓN", "Verificación", "iOS y Android", "¿Qué falta?", "3 # pasos: a, b y c", "estado"];
    const source = comment(HEADER + titles.map((title, index) => `#titulo ${title}\n    #criterio ${index}`).join("\n"));

    assert.deepEqual(warningsOf(source), []);
    assert.deepEqual(tablesOf(source).map(({ title }) => title), titles);
});

test("los criterios se numeran en el orden de la ficha y desde uno en cada requisito", () => {
    const source = comment(`${HEADER}#titulo Verificación\n    #criterio Segundo\n    #criterio\n#criterio Primero`) +
        comment("#id RF-002\n#requisito Otro\n#descripcion Otro.\n#criterio Suyo");

    assert.deepEqual(readRequirementComments(source).requirements.map(({ tables }) =>
        tables.flatMap(({ rows }) => rows.map(({ attribute, value }) => [attribute, value[0].text]))), [
        [["CA-01", "Primero"], ["CA-02", "Segundo"]],
        [["CA-01", "Suyo"]]
    ]);
});

test("el texto de una fila se lee tal cual, aunque tenga símbolos reservados", () => {
    const source = comment(`#id RF-001
#requisito Usar #1 y #nombres
#descripcion
    Correo: ana@ejemplo.mx
    @ana revisa la nota: # no es un título
    #tampoco, esto
    #1 y ## tampoco`);

    assert.deepEqual(warningsOf(source), []);
    assert.equal(requirementOf(source).name, "Usar #1 y #nombres");
    assert.equal(
        requirementOf(source).description[0].text,
        "Correo: ana@ejemplo.mx @ana revisa la nota: # no es un título #tampoco, esto #1 y ## tampoco"
    );
});

test("los comentarios ordinarios quedan fuera", () => {
    const sources = [
        "/* Ordena A. */", "// nota #id", "/**\n * Suma dos números.\n * @param a el primero\n * @returns la suma\n */",
        "/* #descripcion Suma. */", "/* #titulo Gestión\n#cabecera a:b */", "/*\n#1 en ventas\n#nota al margen\n@version 2\n*/", "/* escribe a ana@id.mx */",
        "texto = \"/* #id RF-001 */\"", "// /* #id RF-001 */"
    ];

    for (const source of sources) {
        assert.deepEqual(readRequirementComments(source), NOTHING, source);
    }
});

test("un comentario sin cerrar no se lee: ya es un error del programa", () => {
    assert.deepEqual(readRequirementComments("/*\n#id RF-001\nSumar(a)\n    retornar a").warnings, []);
});

test("#proyecto y los enlaces se leen con su ubicación", () => {
    const source = "/* #proyecto Ordenamiento de secuencias */\n" +
        "/*\n Ordena en su lugar.\n #implementa RF-001\n #implementa RNF-001\n*/\nOrdenar(A)\n    retornar A\n" +
        "/** #verifica RF-001 */\nProbarOrdenar()\n    escribir 1\n";
    const { projects, links, requirements, warnings } = readRequirementComments(source);

    assert.deepEqual([requirements, warnings], [[], []]);
    assert.deepEqual(projects, [{
        title: "Ordenamiento de secuencias", location: { startLine: 1, startColumn: 4, endLine: 1, endColumn: 39 }
    }]);
    assert.deepEqual(links.map(({ relation, id, location, commentEndOffset }) =>
        [relation, id, location.startLine, source.slice(commentEndOffset).trimStart().split("(")[0]]), [
        ["implementa", "RF-001", 4, "Ordenar"],
        ["implementa", "RNF-001", 5, "Ordenar"],
        ["verifica", "RF-001", 9, "ProbarOrdenar"]
    ]);
});

test("los encabezados van a la altura del título de su sección", () => {
    // Como en la guía: el título, los encabezados y, con sangría, las filas.
    const source = comment(`${HEADER}#titulo Gestión
#cabecera Atributo:Resultado

    #estado Aprobado
    #prioridad Alta
#titulo Otra
    #cabecera Campo : Dato
    #responsable Luis`);

    assert.deepEqual(warningsOf(source), []);
    assert.deepEqual(tablesOf(source), [
        { title: "Gestión", columns: "Atributo|Resultado", rows: [["Estado", "Aprobado"], ["Prioridad", "Alta"]] },
        { title: "Otra", columns: "Campo|Dato", rows: [["Responsable", "Luis"]] }
    ]);
});

test("el resultado de una prueba es el que se escribe, y sin él no se afirma nada", () => {
    const { links, warnings } = readRequirementComments(comment(
        "#verifica RF-001:Aprobada\n#verifica RF-002 : con dos fallos: el 3 y el 4\n#verifica RF-003\n#implementa RF-004\n#verifica RF-005:Quizá\n" +
        "#verifica RF-006:"
    ));

    assert.deepEqual(links.map(({ id, result }) => [id, result]), [
        ["RF-001", "Aprobada"], ["RF-002", "con dos fallos: el 3 y el 4"], ["RF-003", null], ["RF-004", null],
        ["RF-005", "Quizá"], ["RF-006", null]
    ]);
    assert.deepEqual(warnings, []);
});

test("en un atributo propio, los dos puntos separan el nombre del valor", () => {
    const source = comment(`${HEADER}#extra costo : 100, sin impuestos: 90
#extra Riesgo:Bajo
#extra Ejercicios:
    - Uno, dos
    - Tres
#extra Nota:primera línea
    y su continuación`);

    assert.deepEqual(warningsOf(source), []);
    assert.deepEqual(tablesOf(source)[0].rows, [
        ["Costo", "100, sin impuestos: 90"], ["Riesgo", "Bajo"], ["Ejercicios", ["Uno, dos", "Tres"]],
        ["Nota", "primera línea y su continuación"]
    ]);
});

test("cada error de escritura tiene su aviso en el lugar exacto", () => {
    const cases = [
        // Etiquetas
        [`${HEADER}#priordad Alta`, ["UNKNOWN_LABEL", "#priordad"]],
        [`${HEADER}#Versión 1.0`, ["UNKNOWN_LABEL", "#Versión"]],
        [`${HEADER}#costo Bajo`, ["UNKNOWN_LABEL", "#costo"]],
        [`${HEADER}# estado Bajo`, ["UNNAMED_LABEL", "# estado Bajo"]],
        [`${HEADER}#version: 1.0`, ["LABEL_COLON", "#version"]],
        [`${HEADER}#estado Uno\n#estado Dos`, ["REPEATED_LABEL", "#estado"]],
        ["#requisito Ordenar\n#descripcion Ordena A.", ["MISSING_LABEL", "#requisito Ordenar"]],
        ["#id RF-001\n#requisito Ordenar", ["MISSING_LABEL", "#id RF-001"]],
        ["#id RF-001\n#requisito\n#descripcion Ordena A.", ["EMPTY_LABEL", "#requisito"]],
        ["#id\n#requisito Ordenar\n#descripcion Ordena A.", ["EMPTY_LABEL", "#id"]],
        // Identificadores
        ["#id RF-1\n#requisito Ordenar\n#descripcion Ordena A.", ["INVALID_ID", "RF-1"]],
        ["#id rf-001\n#requisito Ordenar\n#descripcion Ordena A.", ["INVALID_ID", "rf-001"]],
        [`${HEADER}#dependencias\n    - RF-002\n    - Ninguna`, ["INVALID_ID", "Ninguna"]],
        [`${HEADER}#dependencias RF-002, RNF-3`, ["INVALID_ID", "RNF-3"]],
        ["#implementa RF-001, RF-002", ["SECOND_LINK", "RF-002"]],
        ["#implementa RF-1", ["INVALID_ID", "RF-1"]],
        ["#verifica", ["EMPTY_LABEL", "#verifica"]],
        // Secciones y encabezados
        [`${HEADER}#\n    #estado Uno`, ["UNNAMED_LABEL", "#"]],
        [`${HEADER}#titulo\n    #estado Uno`, ["UNNAMED_SECTION", "#titulo"]],
        [`${HEADER}#titulo: uno\n    #estado Uno`, ["LABEL_COLON", "#titulo"]],
        [`${HEADER}#Gestión\n    #estado Uno`, ["UNKNOWN_LABEL", "#Gestión"]],
        [`${HEADER}#titulo uno\n    #estado Uno\n    #titulo dos\n        #riesgo Bajo`, ["NESTED_SECTION", "#titulo dos"]],
        [`${HEADER}#titulo uno\n#cabecera Campo\n    #estado Uno`, ["INVALID_COLUMNS", "#cabecera Campo"]],
        [`${HEADER}#titulo uno\n#cabecera a:b:c\n    #estado Uno`, ["INVALID_COLUMNS", "#cabecera a:b:c"]],
        [`${HEADER}#titulo uno\n#cabecera a: \n    #estado Uno`, ["INVALID_COLUMNS", "#cabecera a:"]],
        [`${HEADER}#titulo uno\n#cabecera a:b\n#cabecera c:d\n    #estado Uno`, ["MISPLACED_COLUMNS", "#cabecera c:d"]],
        [`${HEADER}#titulo uno\n    #estado Uno\n#cabecera a:b`, ["MISPLACED_COLUMNS", "#cabecera a:b"]],
        [`${HEADER}#titulo uno\n    #estado Uno\n    #cabecera a:b`, ["MISPLACED_COLUMNS", "#cabecera a:b"]],
        // Va después de su título, no antes.
        [`${HEADER}#cabecera a:b\n#titulo uno\n    #estado Uno`, ["MISPLACED_COLUMNS", "#cabecera a:b"]],
        ["#titulo uno\n    #id RF-001\n#requisito Ordenar\n#descripcion Ordena A.", ["HEADER_IN_SECTION", "#id"]],
        // Atributos propios
        [`${HEADER}#extra\n    Pilas`, ["UNNAMED_EXTRA", "#extra"]],
        [`${HEADER}#extra: Tema:Pilas`, ["LABEL_COLON", "#extra"]],
        [`${HEADER}#extra Tema:`, ["EMPTY_EXTRA", "#extra Tema:"]],
        [`${HEADER}#extra Tema Pilas`, ["EMPTY_EXTRA", "#extra Tema Pilas"]],
        // Sangría
        [`${HEADER}#fuente\nLibro\nde texto`, ["LOOSE_TEXT", "Libro"]],
        [`${HEADER}#titulo uno\n    #estado Uno\nsuelto`, ["LOOSE_TEXT", "suelto"]],
        ["#id RF-001\n#requisito Ordenar\n#descripcion\nOrdena A.", ["LOOSE_TEXT", "Ordena A."]],
        ["#id RF-001\n    nota\n#requisito Ordenar\n#descripcion Ordena A.", ["LOOSE_TEXT", "nota"]],
        ["#id RF-001\n#requisito Ordenar\n  #descripcion Ordena A.", ["INDENTED_MARK", "#descripcion Ordena A."]],
        // Una sección se reconoce por sus filas; un solo aviso, no uno por fila.
        [`${HEADER}   #titulo Lo que sea\n       #riesgo Bajo\n       #fuente Libro\n#estado Uno`, ["INDENTED_MARK", "#titulo Lo que sea"]],
        [`${HEADER}   #titulo Otra\n   #cabecera a:b`, ["INDENTED_MARK", "#titulo Otra"]],
        // Comentarios
        [`${HEADER}#implementa RF-001`, ["SEPARATE_COMMENT", "#implementa"]],
        [`${HEADER}#proyecto Ordenar`, ["SEPARATE_COMMENT", "#proyecto"]],
        ["#proyecto Ordenar\n#implementa RF-001", ["SEPARATE_COMMENT", "#implementa"]],
        ["#proyecto Ordenar\n#version 1.0", ["ONLY_IN_REQUIREMENT", "#version"]],
        ["#proyecto", ["EMPTY_LABEL", "#proyecto"]],
        // Etiquetas que deciden de qué trata el comentario
        ["#implemneta RF-001", ["UNKNOWN_LABEL", "#implemneta"]],
        ["#Proyecto Ordenar", ["UNKNOWN_LABEL", "#Proyecto"]],
        ["#ID RF-001", ["UNKNOWN_LABEL", "#ID"]],
        // El símbolo de las pruebas en lugar del de los requisitos
        ["@id RF-001\n@requisito Ordenar\n@descripcion Ordena A.", ["WRONG_SYMBOL", "@id"]],
        ["Ordena A.\n@implementa RF-001", ["WRONG_SYMBOL", "@implementa"]],
        [`${HEADER}#titulo uno\n    @estado Uno`, ["WRONG_SYMBOL", "@estado"]],
        // Resultado de una prueba
        ["#verifica RF-001 Aprobada", ["RESULT_COLON", "Aprobada"]],
        ["#verifica RF-001, Aprobada", ["RESULT_COLON", "Aprobada"]],
        ["#implementa RF-001 a medias", ["RESULT_COLON", "a medias"]],
        ["#implementa RF-001:Aprobada", ["RESULT_IN_IMPLEMENTATION", "Aprobada"]]
    ];

    for (const [body, ...expected] of cases) {
        for (const source of [comment(body), `/*\n${body.split("\n").map(line => ` * ${line}`).join("\n")}\n */`]) {
            assert.deepEqual(warningsOf(source), expected, source);
        }
    }

    assert.deepEqual(warningsOf("// #implementa RF-001\n"), [["LINE_COMMENT", "#implementa RF-001"]]);
});

test("dos requisitos en un comentario se leen por separado, con un aviso", () => {
    const source = comment(`${HEADER}#id RNF-001\n#requisito Memoria\n#descripcion Usa O(1).`);

    assert.deepEqual(warningsOf(source), [["SECOND_ID", "#id"]]);
    assert.deepEqual(readRequirementComments(source).requirements.map(({ id, name }) => [id.type, name]), [
        ["Funcional", "Ordenar"], ["No funcional", "Memoria"]
    ]);
});

test("un requisito con errores conserva lo que se pudo leer", () => {
    const requirement = requirementOf(comment("#id RF-1\n#estado Uno\n#costo Bajo\n#titulo\n    #riesgo Alto"));

    assert.deepEqual([requirement.id, requirement.idText, requirement.name], [null, "RF-1", null]);
    assert.deepEqual(requirement.tables.map(({ title, rows }) => [title, rows.length]), [[null, 1], ["", 1]]);
});

test("los avisos explican cómo corregir", () => {
    const messages = body => readRequirementComments(comment(body)).warnings.map(({ message }) => message);

    assert.deepEqual(messages(`${HEADER}#priordad Alta\n#costo Bajo`), [
        "La etiqueta «#priordad» no existe. ¿Quisiste escribir «#prioridad»?",
        "La etiqueta «#costo» no existe. Para un título usa «#titulo costo»; para un atributo propio, «#extra costo:valor»."
    ]);
    assert.deepEqual(messages("@verifica RF-001"), [
        "Las etiquetas de los requisitos empiezan con «#», no con «@»: «#verifica»."
    ]);
    assert.deepEqual(["#implementa RF-001:Aprobada", "#implementa RF-001 a medias", "#verifica RF-001 fallida", "#implementa RF-001, RF-002"]
        .flatMap(messages), [
        "«Aprobada» no se mostrará: el resultado se escribe en «#verifica».",
        "«a medias» no se mostrará: «#implementa» sólo lleva el identificador.",
        "Faltan los dos puntos antes del resultado: «#verifica RF-001:fallida».",
        "Cada identificador va en su propia etiqueta. Escribe «#implementa RF-002» en otra línea."
    ]);
    assert.deepEqual(messages(`${HEADER}#titulo uno\n#cabecera Campo\n    #estado Uno`), [
        "La cabecera lleva dos nombres separados por dos puntos: «#cabecera Atributo:Valor»."
    ]);
    assert.deepEqual(messages(`${HEADER}#estado Uno\n#estado Dos`), [
        "«#estado» ya está en la línea 5. Para varios valores usa una lista con «-»."
    ]);
    assert.deepEqual(messages("#id RF-001\n#requisito Ordenar\n#descripcion\nOrdena A."), [
        "Este texto queda fuera de «#descripcion» y no se mostrará: necesita más sangría que la etiqueta."
    ]);
});

/** Cada token con el texto que colorea. */
function tokensOf(source) {
    const lines = source.split(/\r\n?|\n/u);

    return getRequirementTokens(source).map(({ type, location }) => {
        assert.equal(location.startLine, location.endLine);
        return [type, lines[location.startLine - 1].slice(location.startColumn - 1, location.endColumn)];
    });
}

test("se colorean las etiquetas, los títulos, los símbolos y los identificadores", () => {
    const body = `#id RF-001
#requisito Ordenar #id RF-002
#descripcion
    Usa - y : sin color, como RF-003.
    - Un elemento
#titulo Mis datos
#cabecera Campo propio:Valor
    #dependencias
        - RNF-001 y RNF-2
    #extra Nombre largo:
        Texto
    #extra Costo:Bajo`;
    const expected = [
        ["keyword", "#id"], ["enumMember", "RF-001"], ["keyword", "#requisito"],
        ["keyword", "#descripcion"], ["operator", "-"],
        ["keyword", "#titulo"], ["class", "Mis datos"],
        ["keyword", "#cabecera"], ["property", "Campo propio"], ["operator", ":"], ["property", "Valor"],
        ["keyword", "#dependencias"], ["operator", "-"], ["enumMember", "RNF-001"],
        ["keyword", "#extra"], ["property", "Nombre largo"], ["operator", ":"],
        ["keyword", "#extra"], ["property", "Costo"], ["operator", ":"]
    ];

    assert.deepEqual(tokensOf(comment(body)), expected);
    assert.deepEqual(tokensOf(`/**\r\n${body.split("\n").map(line => ` * ${line}`).join("\r\n")}\r\n */`), expected);
    assert.deepEqual(tokensOf("/* #proyecto Curso */\n/*\nNota #verifica\n#verifica RF-001:fallida\n*/"), [
        ["keyword", "#proyecto"], ["keyword", "#verifica"], ["enumMember", "RF-001"], ["operator", ":"], ["string", "fallida"]
    ]);
    assert.ok(expected.every(([type]) => REQUIREMENT_TOKEN_TYPES.includes(type)));
});

test("lo que no se reconoce conserva el color del comentario", () => {
    for (const body of ["@param a", "#implemnta RF-001", "// #id RF-001", "#titulo Gestión"]) {
        assert.deepEqual(tokensOf(comment(body)), [], body);
    }

    assert.deepEqual(tokensOf(comment("#id RF-1\n#requisito Uno\n#descripcion Dos\n#costo Bajo\n#proyecto No\n#nada a, b")), [
        ["keyword", "#id"], ["keyword", "#requisito"], ["keyword", "#descripcion"]
    ]);
});

test("los tokens del código no entran en los comentarios, tampoco si el programa tiene errores", () => {
    const source = `${comment(`${HEADER}#fuente Sumar(a)`)}Sumar(a)\n    retornar a +\n`;
    const code = new SemanticTokenService().getDocumentTokens({ sourceCode: source });

    assert.deepEqual(code.map(({ name, location }) => [name, location.startLine]), [["Sumar", 7], ["a", 7], ["a", 8]]);
});

test("los identificadores tienen un prefijo conocido y tres dígitos", () => {
    assert.equal(parseRequirementId("RNF-120").number, 120);

    for (const text of ["", "RF-01", "RF-0001", "RF001", "RX-001", "rf-001", " RF-001", "RF-001\n", "RF-٠٠١"]) {
        assert.equal(parseRequirementId(text), null, JSON.stringify(text));
    }
});

test("las etiquetas se escriben en minúsculas y sin acentos, y se sugiere la más parecida", () => {
    for (const [name, { title }] of REQUIREMENT_LABELS) {
        assert.match(name, /^[a-z]+$/u);
        assert.equal(suggestLabel(name.toUpperCase()), name);
        assert.match(title, /^\p{Lu}/u);
    }

    assert.equal(suggestLabel("descripción"), "descripcion");
    assert.equal(suggestLabel("criterios"), "criterio");
    assert.equal(suggestLabel("ide"), null);
});

test("ningún comentario del repositorio se confunde con un requisito", () => {
    const files = execFileSync("git", ["ls-files", "*.clrs"], { encoding: "utf8", cwd: new URL("..", import.meta.url) })
        .split("\n").filter(file => file !== "" && !file.startsWith("test/fixtures/requirements/"));

    assert.ok(files.length > 50);
    for (const file of files) {
        const result = readRequirementComments(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
        assert.deepEqual(result, NOTHING, file);
    }
});
