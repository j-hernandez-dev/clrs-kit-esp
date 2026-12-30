import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CLRSRequirementIntelligenceProvider } from "../extension/providers/RequirementIntelligenceProvider.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { readRequirementComments } from "../src/requirements/RequirementCommentReader.js";
import { RequirementIntelligenceService } from "../src/requirements/RequirementIntelligenceService.js";
import { REQUIREMENT_LABELS } from "../src/requirements/RequirementLabels.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { programReader } from "./support/ProgramReader.js";

const PROJECT = {
    "principal.clrs": "/* #proyecto P */\n",
    "requisitos.clrs": "/*\n#id RF-004\n#requisito Ordenar\n#descripcion Ordena A.\n#dependencias RNF-001\n*/\n" +
        "/*\n#id RNF-001\n#requisito Memoria\n#descripcion Usa O(1).\n*/\n",
    "orden.clrs": "/* #implementa RF-004 */\nOrdenar(A)\n    retornar A\n"
};

/** Un documento con el cursor en «|», dentro del proyecto de prueba. */
function createRequest(marked, files = PROJECT) {
    const offset = marked.indexOf("|");
    const sourceCode = marked.slice(0, offset) + marked.slice(offset + 1);
    const resolver = new MemorySourceResolver(Object.fromEntries(
        Object.entries({ ...files, "nuevo.clrs": sourceCode }).map(([name, text]) => [`/p/${name}`, text])
    ));
    const lines = sourceCode.slice(0, offset).split("\n");

    return {
        service: new RequirementIntelligenceService({
            projectService: new RequirementProjectService({ readFunctions: programReader.readFunctions, sourceResolver: resolver })
        }),
        document: { sourceCode, documentName: "nuevo.clrs", sourcePath: "/p/nuevo.clrs" },
        offset,
        position: { line: lines.length, column: lines.at(-1).length + 1 }
    };
}

async function complete(marked, options) {
    const { service, document, offset } = createRequest(marked);

    return service.getCompletions(document, offset, options);
}

const labelsOf = async (marked, options) => (await complete(marked, options)).map(({ label }) => label);

/** Aplica una sugerencia como VS Code y devuelve el texto, con los valores de ejemplo. */
async function accept(marked, label) {
    const { document } = createRequest(marked);
    const item = (await complete(marked)).find(candidate => candidate.label === label);
    assert.ok(item, `Falta ${label}`);

    let source = document.sourceCode;
    let { startOffset, endOffset } = item;

    if (item.reindent != null) {
        const { startOffset: from, endOffset: to, newText } = item.reindent;
        source = source.slice(0, from) + newText + source.slice(to);
        startOffset += newText.length - (to - from);
        endOffset += newText.length - (to - from);
    }

    const lineStart = source.lastIndexOf("\n", startOffset - 1) + 1;
    const [indentation] = /^\s*/u.exec(source.slice(lineStart, startOffset));
    const text = item.insertText
        .replace(/\$\{\d+:([^}]*)\}|\$\d+/gu, "$1")
        .replaceAll("\n", `\n${indentation}`)
        .replaceAll("\t", "    ");
    // El editor escribe el espacio donde queda el cursor.
    const cursor = item.insertText.indexOf("$1");
    const written = !item.suggestNext ? text : cursor < 0 ? `${text} ` : `${text.slice(0, cursor)} ${text.slice(cursor)}`;

    return source.slice(0, startOffset) + written + source.slice(endOffset);
}

const REQUIREMENT = "/*\n#id RF-001\n#requisito Uno\n#descripcion Dos.\n";

test("al empezar un comentario se ofrece de qué puede tratar", async () => {
    const starts = ["#id", "#proyecto", "#implementa", "#verifica"];

    for (const source of ["/* #| */", "/*\n#|\n*/", "    /*\n    #|", "/*\n#|\n\nOrdenar(A)\n    retornar A\n"]) {
        assert.deepEqual(await labelsOf(source), starts, source);
    }

    assert.deepEqual(await labelsOf("/*\n|\n*/"), starts);
    // Un enlace puede acompañar a la documentación de la función y a otros enlaces.
    assert.deepEqual(await labelsOf("/*\nOrdena A.\n#implementa RF-004\n#|\n*/"), ["#implementa", "#verifica"]);
    assert.deepEqual(await labelsOf("/*\n#proyecto P\n#|\n*/"), []);
});

test("en un requisito se ofrecen las etiquetas que faltan, según dónde se escriben", async () => {
    const rows = [...REQUIREMENT_LABELS].filter(([, { role }]) => role === "row")
        .map(([name]) => `#${name}`);

    assert.deepEqual(await labelsOf("/*\n#id RF-001\n#|\n*/"), ["#requisito", "#descripcion", "#titulo", ...rows]);
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#titulo Gestión\n    #version 1\n    #criterio A\n    #|\n*/`),
        ["#titulo", ...rows.filter(name => name !== "#version")]);
    // Las que están después del cursor también cuentan.
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#titulo Gestión\n    #|\n    #estado Uno\n*/`),
        ["#titulo", "#cabecera", ...rows.filter(name => name !== "#estado")]);
    assert.ok(!(await labelsOf("/*\n#id RF-001\n#titulo Gestión\n    #|\n*/")).includes("#requisito"));
});

test("las secciones y los encabezados se ofrecen una vez y donde corresponden", async () => {
    const offers = async marked => (await labelsOf(marked)).filter(label => ["#titulo", "#cabecera"].includes(label));

    assert.deepEqual(await offers(`${REQUIREMENT}#|\n*/`), ["#titulo"]);
    // La cabecera, sólo debajo de un título, con su misma sangría o con más.
    for (const typed of ["#|", "#cab|", "    #|"]) {
        assert.deepEqual(await offers(`${REQUIREMENT}#titulo Gestión\n${typed}\n    #version 1\n*/`), ["#titulo", "#cabecera"], typed);
    }
    assert.deepEqual(await offers(`${REQUIREMENT}#titulo Gestión\n    #version 1\n#|\n*/`), ["#titulo"]);
    assert.deepEqual(await offers(`${REQUIREMENT}#titulo Gestión\n#|\n#cabecera A:B\n*/`), ["#titulo"]);
    assert.deepEqual(await offers("/* #| */"), []);

    // Los títulos sugeridos que aún no están.
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#titulo |\n*/`), ["Gestión", "Especificación", "Trazabilidad", "Verificación"]);
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#titulo Gestión\n    #version 1\n#titulo Ver|\n*/`), [
        "Especificación", "Trazabilidad", "Verificación"
    ]);
});

test("se sugieren los valores habituales y los identificadores del proyecto", async () => {
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#prioridad |\n*/`), ["Alta", "Media", "Baja"]);
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#metodo Prueba u|\n*/`), REQUIREMENT_LABELS.get("metodo").values);
    assert.deepEqual(await labelsOf(`${REQUIREMENT}#version |\n*/`), []);

    // El siguiente número libre de cada tipo.
    assert.deepEqual(await labelsOf("/*\n#id |\n*/"), ["RF-005", "RNF-002"]);
    assert.deepEqual(await labelsOf("/* #implementa | */"), ["RF-004", "RNF-001"]);
    assert.deepEqual(await labelsOf("/*\n#verifica RF-004\n#verifica RN|\n*/"), ["RNF-001"]);
    assert.deepEqual(await labelsOf("/* #implementa RF-004 | */"), []);
    // El resultado sólo sigue a `#verifica`.
    assert.deepEqual(await labelsOf("/* #verifica RF-004:| */"), ["Aprobada", "Fallida"]);
    assert.deepEqual(await labelsOf("/* #implementa RF-004: | */"), []);
    assert.equal(await accept("/* #verifica RF-004:Fa| */", "Fallida"), "/* #verifica RF-004:Fallida */");
    assert.equal((await complete("/* #implementa RF-| */"))[0].detail, "Ordenar");
});

test("las dependencias ofrecen los requisitos que aún no nombran", async () => {
    // El propio requisito es RF-001, que no depende de sí mismo.
    for (const [value, expected] of [
        ["#dependencias |", ["RF-004", "RNF-001"]],
        ["#dependencias RF-004, |", ["RNF-001"]],
        ["#dependencias\n    - |", ["RF-004", "RNF-001"]],
        ["#dependencias\n    - RF-004\n    - RN|", ["RNF-001"]],
        ["#dependencias\n    - |\n    - RNF-001", ["RF-004"]],
        ["#dependencias\n    - RF-004 por el |", []],
        ["#fuente\n    - |", []]
    ]) {
        assert.deepEqual(await labelsOf(`${REQUIREMENT}${value}\n*/`), expected, value);
    }
});

test("lo que se inserta es válido, y conserva la sangría del comentario", async () => {
    assert.equal(await accept("/*\n#|\n*/", "#id"), "/*\n#id \n#requisito Nombre\n#descripcion\n    Texto\n*/");
    assert.equal(await accept("  /*\n  #|\n  */", "#id"), "  /*\n  #id \n  #requisito Nombre\n  #descripcion\n      Texto\n  */");
    assert.equal(await accept(`${REQUIREMENT}#titulo Gestión\n    #|\n*/`, "#entradas"), `${REQUIREMENT}#titulo Gestión\n    #entradas\n        - \n*/`);
    assert.equal(await accept("  /*\n  #id RF-001\n  #titulo uno\n      #|\n  */", "#extra"),
        "  /*\n  #id RF-001\n  #titulo uno\n      #extra Nombre:Valor\n  */");
    assert.equal(await accept(`${REQUIREMENT}#titulo |\n*/`, "Gestión"), `${REQUIREMENT}#titulo Gestión\n    \n*/`);
    // La cabecera pasa a la altura de su título y deja el cursor en la primera fila.
    assert.equal(await accept(`${REQUIREMENT}#titulo Gestión\n    #|\n*/`, "#cabecera"),
        `${REQUIREMENT}#titulo Gestión\n#cabecera Atributo:Valor\n    \n*/`);
    // Con un valor ya escrito sólo cambia la etiqueta.
    assert.equal(await accept(`${REQUIREMENT}#pri| Alta\n*/`, "#prioridad"), `${REQUIREMENT}#prioridad Alta\n*/`);
    assert.equal(await accept(`${REQUIREMENT}#estado En |\n*/`, "En desarrollo"), `${REQUIREMENT}#estado En desarrollo\n*/`);
});

test("una marca escrita con demasiada sangría se coloca en su nivel", async () => {
    const source = `${REQUIREMENT}#titulo Gestión\n    #fuente\n        Libro\n        #|\n*/`;
    assert.equal(await accept(source, "#estado"), `${REQUIREMENT}#titulo Gestión\n    #fuente\n        Libro\n    #estado \n*/`);
    assert.equal(await accept(source, "#titulo"), `${REQUIREMENT}#titulo Gestión\n    #fuente\n        Libro\n#titulo \n*/`);
    assert.equal(await accept("  /*\n  #id RF-001\n  #descripcion\n      Texto\n      #|\n  */", "#requisito"),
        "  /*\n  #id RF-001\n  #descripcion\n      Texto\n  #requisito \n  */");
    // Junto a la apertura no hay una sangría que copiar.
    assert.equal(await accept("/* #id RF-001\n     #|\n*/", "#requisito"), "/* #id RF-001\n     #requisito \n*/");
});

test("fuera de los comentarios de bloque, o al sangrar, no se ofrece nada", async () => {
    for (const source of ["#|", "x = |1", "// #|", "x = \"/* #|\"", "/* a */ #|", `${REQUIREMENT}#fuente Un #|\n*/`, `${REQUIREMENT}texto|\n*/`]) {
        assert.deepEqual(await labelsOf(source), [], source);
    }

    assert.deepEqual(await labelsOf("/*\n    |\n*/", { isExplicit: false }), []);
    assert.deepEqual(await labelsOf("/* #implementa | */", { isExplicit: false }), ["RF-004", "RNF-001"]);
});

test("dentro de un comentario no se sugiere código", () => {
    const labels = (sourceCode, line, column) => new LanguageIntelligenceService()
        .getCompletions({ sourceCode, position: { line, column } }).length;

    assert.equal(labels("/* a */\nx = 1\n", 1, 4), 0);
    assert.equal(labels("x = 1 // nota\n", 1, 10), 0);
    assert.equal(labels("/* sin cerrar\nx", 2, 2), 0);
    assert.ok(labels("/* a */\nx = 1\n", 2, 1) > 0);
    assert.ok(labels("/* a */ \n", 1, 9) > 0);
});

test("al pasar el cursor se explica la etiqueta o se resume el requisito", async () => {
    const hover = marked => {
        const { service, document, position } = createRequest(marked);
        return service.getHover(document, position);
    };

    assert.equal((await hover(`${REQUIREMENT}#prio|ridad Alta\n*/`)).title, "Prioridad");
    const { requirement, location } = await hover("/* #implementa RF|-004 */\nx = 1\n");
    assert.deepEqual([requirement.name, requirement.fileName, requirement.implementations.length], ["Ordenar", "requisitos.clrs", 2]);
    assert.deepEqual([location.startColumn, location.endColumn], [16, 21]);
    assert.equal(await hover("/* #implementa RF-0|99 */\nx = 1\n"), null);
    assert.equal(await hover("/* nota sobre RF-0|04 */"), null);

    for (const [name, { help }] of REQUIREMENT_LABELS) {
        assert.match(help, /\.$/u, name);
    }
});

test("un identificador lleva a su declaración y a donde se usa", async () => {
    const request = createRequest("/* #verifica RNF-|001 */\nx = 1\n");
    const { service, document, position } = request;
    const places = locations => locations.map(({ sourceId, startLine, startColumn }) =>
        `${sourceId.replace("/p/", "")}:${startLine}:${startColumn}`);

    assert.deepEqual(places(await service.getDefinitions(document, position)), ["requisitos.clrs:8:1"]);
    assert.deepEqual(places(await service.getReferences(document, position)), ["requisitos.clrs:5:15", "nuevo.clrs:1:14"]);
    assert.equal((await service.getReferences(document, position, { includeDeclaration: true })).length, 3);
    assert.deepEqual(await service.getDefinitions(document, { line: 2, column: 1 }), []);
});

test("el adaptador entrega las sugerencias, la ayuda y los destinos a VS Code", async () => {
    class MarkdownString {
        constructor(value = "") { this.value = value; }
        appendText(text) { this.value += text.replace(/[*_`]/gu, "\\$&"); }
        appendMarkdown(text) { this.value += text; }
    }
    const errors = [];
    const { service, document: source } = createRequest("/* #implementa | */\nx = 1\n");
    const provider = new CLRSRequirementIntelligenceProvider({
        vscodeApi: {
            MarkdownString,
            CompletionItem: class { constructor(label, kind) { Object.assign(this, { label, kind }); } },
            CompletionItemKind: { Keyword: 1, Class: 2, Value: 3, Reference: 4 },
            CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1 },
            SnippetString: class { constructor(value) { this.value = value; } },
            Hover: class { constructor(contents, range) { Object.assign(this, { contents, range }); } },
            Location: class { constructor(uri, range) { Object.assign(this, { uri, range }); } },
            Range: class { constructor(...values) { this.values = values; } },
            Uri: { file: fsPath => ({ fsPath }) }
        },
        intelligenceService: service, languageId: "clrs-es", developerLogger: { error: message => errors.push(message) }
    });
    const open = sourceCode => ({
        languageId: "clrs-es", fileName: source.sourcePath, uri: { scheme: "file", fsPath: source.sourcePath },
        getText: () => sourceCode, offsetAt: ({ character }) => character,
        positionAt: character => ({ line: 0, character }), lineCount: 1, lineAt: () => ({ text: sourceCode.split("\n")[0] })
    });
    const document = open(source.sourceCode);

    const [first] = await provider.provideCompletionItems(document, { line: 0, character: 15 }, null, { triggerKind: 1 });
    assert.deepEqual([first.label, first.kind, first.insertText.value, first.range.values], ["RF-004", 4, "RF-004", [0, 15, 0, 15]]);

    const linked = open("/* #implementa RF-004 */\nx = 1\n");
    const hover = await provider.provideHover(linked, { line: 0, character: 17 });
    assert.match(hover.contents.value, /^\*\*RF-004\*\* · Ordenar\n\n_Funcional_ · requisitos\.clrs, línea 2\n\nOrdena A\.\n\nImplementaciones: \d · Pruebas: 0$/u);
    const [definition] = await provider.provideDefinition(linked, { line: 0, character: 17 });
    assert.equal(definition.uri.fsPath, "/p/requisitos.clrs");

    assert.deepEqual(await provider.provideCompletionItems({ languageId: "javascript" }, { line: 0, character: 0 }), []);
    service.getHover = () => Promise.reject(new Error("disco"));
    assert.equal(await provider.provideHover(linked, { line: 0, character: 17 }), null);
    assert.equal(errors.length, 1);
});

test("los fragmentos de código escriben comentarios sin avisos", () => {
    const snippets = JSON.parse(readFileSync(new URL("../extension/snippets/clrs-requirements.code-snippets", import.meta.url), "utf8"));
    const written = Object.fromEntries(Object.values(snippets).map(({ prefix, body }) => [
        prefix,
        readRequirementComments(body.join("\n")
            .replace(/\$\{\d+\|([^,|]*)[^}]*\}/gu, "$1").replace(/\$\{\d+(?::([^}]*))?\}/gu, (_, text) => text ?? ""))
    ]));

    assert.deepEqual(Object.entries(written).flatMap(([, { warnings }]) => warnings), []);
    assert.deepEqual(Object.keys(written), ["requisito", "requisitocompleto", "proyecto", "implementa", "verifica"]);
    assert.deepEqual(written.requisitocompleto.requirements[0].tables.map(({ title }) => title), ["Gestión", "Verificación"]);
    // Los valores de las listas son los del catálogo.
    for (const name of ["estado", "prioridad", "metodo"]) {
        const line = snippets["Requisito Completo"].body.find(text => text.includes(`#${name}`));
        assert.deepEqual(/\|(.*)\|/u.exec(line)[1].split(","), REQUIREMENT_LABELS.get(name).values);
    }
});
