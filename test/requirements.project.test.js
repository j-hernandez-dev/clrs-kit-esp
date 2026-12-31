import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { VSCodeSourceResolver } from "../extension/adapters/VSCodeSourceResolver.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import { loadRequirementProject } from "../src/requirements/RequirementProjectLoader.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { programReader } from "./support/ProgramReader.js";

const requirement = (id, extra = "") => `/*\n#id ${id}\n#requisito Nombre ${id}\n#descripcion Texto.\n${extra}*/\n`;
const project = title => `/* #proyecto ${title} */\n`;
const sort = "Ordenar(A)\n    retornar A\n";

/** Carga desde un documento de la carpeta «/p», con los demás archivos dados. */
function load(files, document = "principal.clrs", options = {}) {
    const sources = Object.fromEntries(Object.entries(files).map(([name, text]) => [`/p/${name}`, text]));

    return loadRequirementProject({
        readFunctions: source => programReader.readFunctions(source),
        sourceCode: files[document],
        documentName: document,
        sourcePath: `/p/${document}`,
        resolver: new MemorySourceResolver(sources),
        ...options
    });
}

const idsOf = ({ requirements }) => requirements.map(({ idText }) => idText);
const namesOf = ({ files }) => files.map(({ name }) => name);
const linksOf = links => links.map(({ fileName, functionName, code, location }) =>
    [fileName, functionName, code, location.startLine]);
const warningsOf = ({ warnings }) => warnings.map(({ code, location }) => [
    code.replace("CLRS_REQUIREMENT_", ""), location.sourceId?.replace("/p/", "") ?? null, location.startLine
]);

test("#proyecto reúne los archivos de su carpeta y sus subcarpetas, se incluyan o no", async () => {
    const files = {
        "principal.clrs": `${project("Ordenamiento")}incluir "./lib/orden.clrs"\nescribir 1\n`,
        "requisitos.clrs": requirement("RNF-002") + requirement("RF-010", "#dependencias\n    - RNF-002\n    - RF-002\n"),
        "lib/orden.clrs": `/*\n#implementa RF-002\n#implementa RNF-002\n*/\n${sort}`,
        "lib/hondo/otro.clrs": requirement("RF-002"),
        "pruebas/orden.clrs": `incluir "../lib/orden.clrs"\n/* #verifica RF-002 */\nProbar()\n    escribir 1\n`,
        "notas.txt": requirement("RF-050"),
        ".clrs/copia.clrs": requirement("RF-051"),
        "node_modules/x/x.clrs": requirement("RF-052")
    };

    // El proyecto es el mismo desde cualquiera de sus archivos.
    for (const document of ["principal.clrs", "lib/hondo/otro.clrs", "pruebas/orden.clrs"]) {
        const result = await load(files, document);

        assert.deepEqual([result.title, result.root, result.isDeclared, result.isPartial], ["Ordenamiento", "/p/", true, false]);
        assert.deepEqual(warningsOf(result), []);
        assert.deepEqual(namesOf(result), [
            "principal.clrs", "requisitos.clrs", "lib/orden.clrs", "pruebas/orden.clrs", "lib/hondo/otro.clrs"
        ]);
        // Primero los funcionales y después los no funcionales, por número.
        assert.deepEqual(idsOf(result), ["RF-002", "RF-010", "RNF-002"]);

        const [second, tenth, memory] = result.requirements;
        assert.equal(second.fileName, "lib/hondo/otro.clrs");
        assert.deepEqual(second.location, {
            startLine: 2, startColumn: 1, endLine: 2, endColumn: 10, sourceId: "/p/lib/hondo/otro.clrs"
        });
        assert.deepEqual(linksOf(second.implementations), [["lib/orden.clrs", "Ordenar", "Ordenar(A)", 5]]);
        assert.deepEqual(linksOf(second.verifications), [["pruebas/orden.clrs", "Probar", "Probar()", 3]]);
        assert.deepEqual(linksOf(memory.implementations), [["lib/orden.clrs", "Ordenar", "Ordenar(A)", 5]]);
        assert.deepEqual(memory.verifications, []);
        assert.deepEqual(tenth.dependencies.map(({ id, exists }) => [id, exists]), [["RNF-002", true], ["RF-002", true]]);
        assert.equal(tenth.tables[0].rows[0].location.sourceId, "/p/requisitos.clrs");
    }
});

test("cada archivo pertenece al proyecto más cercano hacia arriba", async () => {
    const files = {
        "principal.clrs": project("Curso") + requirement("RF-001"),
        "tarea/principal.clrs": project("Tarea") + requirement("RF-001"),
        "tarea/lib/pila.clrs": requirement("RF-002"),
        "apuntes/lista.clrs": requirement("RF-002")
    };
    const outer = await load(files, "apuntes/lista.clrs");
    const inner = await load(files, "tarea/lib/pila.clrs");

    assert.deepEqual([outer.title, namesOf(outer), warningsOf(outer)], ["Curso", ["principal.clrs", "apuntes/lista.clrs"], []]);
    assert.deepEqual([inner.title, inner.root, namesOf(inner), warningsOf(inner)], [
        "Tarea", "/p/tarea/", ["principal.clrs", "lib/pila.clrs"], []
    ]);
});

test("un archivo dentro de una dependencia no pertenece al proyecto que la usa", async () => {
    const result = await load({
        "principal.clrs": project("Curso") + requirement("RF-001"),
        "node_modules/x/lib.clrs": requirement("RF-002")
    }, "node_modules/x/lib.clrs");

    assert.deepEqual([result.isDeclared, idsOf(result)], [false, ["RF-002"]]);
});

test("sin #proyecto se siguen las inclusiones del documento", async () => {
    const files = {
        "principal.clrs": `incluir "./b.clrs"\nincluir "clrs.lib.std"\n${requirement("RF-001")}`,
        "b.clrs": `incluir "./lib/c.clrs"\n/* #implementa RF-001 */\n${sort}`,
        "lib/c.clrs": requirement("RF-003"),
        "suelto.clrs": requirement("RF-004")
    };
    const main = await load(files);

    assert.deepEqual([main.title, main.root, main.isDeclared], ["principal.clrs", null, false]);
    assert.deepEqual([idsOf(main), namesOf(main), warningsOf(main)], [
        ["RF-001", "RF-003"], ["principal.clrs", "b.clrs", "lib/c.clrs"], []
    ]);
    assert.equal(main.requirements[0].implementations[0].fileName, "b.clrs");

    // Desde un archivo incluido no se ve al que lo incluye; el aviso dice qué hacer.
    const included = await load(files, "b.clrs");
    assert.deepEqual(warningsOf(included), [["UNKNOWN_ID", "b.clrs", 2]]);
    assert.match(included.warnings[0].message, /declara el proyecto con «#proyecto»/u);
});

test("un documento sin guardar se lee solo", async () => {
    const source = project("Borrador") + requirement("RF-001") + `/* #implementa RF-001 */\n${sort}`;
    const result = await loadRequirementProject({ readFunctions: source => programReader.readFunctions(source), sourceCode: source, documentName: "Untitled-1" });

    assert.deepEqual([result.title, result.isDeclared, idsOf(result), warningsOf(result)], ["Borrador", false, ["RF-001"], []]);
    assert.equal(result.requirements[0].fileName, "Untitled-1");
    assert.equal("sourceId" in result.requirements[0].location, false);
    assert.deepEqual(linksOf(result.requirements[0].implementations), [["Untitled-1", "Ordenar", "Ordenar(A)", 8]]);

    const untitled = await loadRequirementProject({ readFunctions: source => programReader.readFunctions(source), sourceCode: requirement("RF-001"), documentName: "Untitled-2" });
    assert.equal(untitled.title, "Untitled-2");
});

test("se usa el texto del editor, también si el archivo aún no está en el disco", async () => {
    const files = { "principal.clrs": "escribir 1\n", "b.clrs": requirement("RF-001") };

    const edited = await load(files, "principal.clrs", { sourceCode: project("Nuevo") });
    assert.deepEqual([edited.title, idsOf(edited)], ["Nuevo", ["RF-001"]]);

    const created = await load(files, "nuevo.clrs", { sourceCode: project("Otro") });
    assert.deepEqual([created.title, namesOf(created)], ["Otro", ["b.clrs", "nuevo.clrs", "principal.clrs"]]);
});

test("dos #proyecto en la misma carpeta son un error en ambos y no se cruzan sus requisitos", async () => {
    const files = {
        "a.clrs": project("Uno") + requirement("RF-001", "#costo Bajo\n"),
        "b.clrs": `escribir 1\n${project("Dos")}${requirement("RF-001")}`,
        "lib/c.clrs": "escribir 1\n"
    };
    const result = await load(files, "lib/c.clrs");

    assert.deepEqual(result.requirements, []);
    assert.deepEqual(result.conflicts.map(({ title, fileName, location }) => [title, fileName, location.startLine]), [
        ["Uno", "a.clrs", 1], ["Dos", "b.clrs", 2]
    ]);
    assert.deepEqual(warningsOf(result), [
        ["UNKNOWN_LABEL", "a.clrs", 6], ["PROJECT_CONFLICT", "a.clrs", 1], ["PROJECT_CONFLICT", "b.clrs", 2]
    ]);
    assert.deepEqual(result.warnings.map(({ severity }) => severity), ["warning", "error", "error"]);
    assert.equal(
        result.warnings[1].message,
        "En b.clrs, línea 2 se declara otro proyecto para la misma carpeta. Deja un solo «#proyecto» en cada carpeta."
    );
    assert.equal(result.warnings[1].related[0].location.sourceId, "/p/b.clrs");

    // También en un mismo archivo, y sin afectar a la carpeta de arriba.
    const nested = {
        "principal.clrs": project("Curso") + requirement("RF-001"),
        "tarea/t.clrs": project("Uno") + project("Dos")
    };
    assert.equal((await load(nested, "tarea/t.clrs")).conflicts.length, 2);
    assert.deepEqual(warningsOf(await load(nested)), []);
});

test("los identificadores repetidos se avisan en cada declaración y conservan sus enlaces", async () => {
    const result = await load({
        "principal.clrs": project("P") + requirement("RF-001") + requirement("RF-001") + `/* #implementa RF-001 */\n${sort}`,
        "lib/b.clrs": requirement("RF-001") + requirement("RF-1")
    });

    assert.deepEqual(idsOf(result), ["RF-001", "RF-001", "RF-001", "RF-1"]);
    assert.deepEqual(result.requirements.map(({ implementations }) => implementations.length), [1, 1, 1, 0]);
    assert.deepEqual(warningsOf(result), [
        ["INVALID_ID", "lib/b.clrs", 7],
        ["DUPLICATE_ID", "principal.clrs", 3], ["DUPLICATE_ID", "principal.clrs", 8], ["DUPLICATE_ID", "lib/b.clrs", 2]
    ]);
    assert.deepEqual(result.warnings.slice(1).map(({ message }) => message.split(".")[0] + (message.includes(".clrs") ? ".clrs" : "")), [
        "«RF-001» también está declarado en la línea 8",
        "«RF-001» también está declarado en la línea 3",
        "«RF-001» también está declarado en principal.clrs"
    ]);
});

test("se avisa de las dependencias y los enlaces sin destino", async () => {
    const result = await load({
        "principal.clrs": project("P") +
            requirement("RF-001", "#dependencias\n    - RF-009\n    - RF-001\n    - RF-001\n") +
            "/*\n#implementa RF-008\n#verifica RF-001\n*/\n// fin\n"
    });

    assert.deepEqual(warningsOf(result), [
        ["UNKNOWN_ID", "principal.clrs", 7],
        ["LINK_WITHOUT_CODE", "principal.clrs", 12], ["UNKNOWN_ID", "principal.clrs", 12],
        ["LINK_WITHOUT_CODE", "principal.clrs", 13]
    ]);
    assert.equal(result.warnings[0].message, "No hay ningún requisito «RF-009» en el proyecto.");
    assert.deepEqual(result.requirements[0].dependencies.map(({ id, exists }) => [id, exists]), [["RF-009", false], ["RF-001", true]]);
    assert.deepEqual(result.requirements[0].verifications, []);
});

test("un enlace apunta a la primera línea de código que sigue", async () => {
    const target = async code => {
        const result = await load({ "principal.clrs": `${requirement("RF-001")}${code}` });
        return linksOf(result.requirements[0].implementations).map(([, name, line, number]) => [name, line, number - 5]);
    };

    assert.deepEqual(await target(`/* #implementa RF-001 */\n\n// nota\n/* otra */\n/* más */ ${sort}`), [["Ordenar", "Ordenar(A)", 5]]);
    assert.deepEqual(await target("Ordenar(A)\n    /* #implementa RF-001 */\n    retornar A // fin\n"), [["Ordenar", "retornar A", 3]]);
    assert.deepEqual(await target("/* #implementa RF-001 */ x = \"/* a */\"\n"), [[null, "x = \"/* a */\"", 1]]);
    assert.deepEqual(await target("/* #implementa RF-001 */\r\nOrdenar(A)\r\n    retornar A\r\n"), [["Ordenar", "Ordenar(A)", 2]]);
    // Un programa a medio escribir también se puede enlazar.
    assert.deepEqual(await target("/* #implementa RF-001 */\nOrdenar(A)\n    si A ==\n"), [["Ordenar", "Ordenar(A)", 2]]);
    // Dos etiquetas iguales sobre el mismo código son un solo enlace.
    assert.deepEqual(await target(`/*\n#implementa RF-001\n#implementa RF-001\n*/\n${sort}`), [["Ordenar", "Ordenar(A)", 5]]);

    // Antes de la cabecera, el código es lo que sigue a las inclusiones.
    const result = await load({
        "principal.clrs": `/* #implementa RF-001 */\nincluir "./b.clrs"\n\n${sort}`, "b.clrs": requirement("RF-001")
    });
    assert.deepEqual(linksOf(result.requirements[0].implementations), [["principal.clrs", "Ordenar", "Ordenar(A)", 4]]);
});

test("un proyecto demasiado grande o con archivos ilegibles lo indica", async () => {
    const files = { "principal.clrs": project("P"), "a/a.clrs": requirement("RF-001"), "a/b/b.clrs": requirement("RF-002") };
    const partial = await load(files, "principal.clrs", { maxDirectories: 2 });
    assert.deepEqual([partial.isPartial, idsOf(partial)], [true, ["RF-001"]]);

    const resolver = new MemorySourceResolver({ "/p/principal.clrs": project("P"), "/p/a/a.clrs": "" });
    const read = resolver.read.bind(resolver);
    resolver.read = sourceId => {
        if (sourceId.endsWith("a.clrs")) {
            throw new Error("EACCES");
        }
        return read(sourceId);
    };
    const unreadable = await load(files, "principal.clrs", { resolver });
    assert.deepEqual([unreadable.unreadable, namesOf(unreadable)], [["a/a.clrs"], ["principal.clrs"]]);
});

test("en el disco, el editor usa sus documentos abiertos y no sigue enlaces simbólicos", async context => {
    const root = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "clrs-requisitos-")));
    context.after(() => rmSync(root, { recursive: true, force: true }));

    const write = (name, text) => {
        mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
        writeFileSync(path.join(root, name), text);
    };
    write("proyecto/principal.clrs", project("Disco"));
    write("proyecto/Lib/orden.clrs", requirement("RF-001"));
    write("proyecto/Lib/vieja.clrs", "escribir 1\n");
    write("fuera/ajeno.clrs", requirement("RF-009"));

    const { symlinkSync } = await import("node:fs");
    symlinkSync(path.join(root, "fuera"), path.join(root, "proyecto", "enlace"), "junction");

    const open = path.join(root, "proyecto", "Lib", "vieja.clrs");
    const resolver = new VSCodeSourceResolver({
        vscodeApi: {
            workspace: {
                textDocuments: [{ uri: { scheme: "file", fsPath: open }, getText: () => requirement("RF-002") }]
            }
        },
        diskResolver: new NodeSourceResolver()
    });
    const sourcePath = path.join(root, "proyecto", "principal.clrs");
    const result = await loadRequirementProject({
        readFunctions: source => programReader.readFunctions(source),
        sourceCode: project("Disco"), documentName: "principal.clrs", sourcePath, resolver
    });

    assert.deepEqual([result.title, idsOf(result), namesOf(result)], [
        "Disco", ["RF-001", "RF-002"], ["principal.clrs", "Lib/orden.clrs", "Lib/vieja.clrs"]
    ]);
    assert.deepEqual(await resolver.listDirectory(`${root.replaceAll("\\", "/")}/no-existe/`), { files: [], directories: [] });
});

test("el proyecto es inmutable y se puede enviar a una ventana", async () => {
    const result = await load({
        "principal.clrs": project("P") + requirement("RF-001", "#criterio A\n") + `/* #implementa RF-001 */\n${sort}`
    });
    const assertFrozen = value => {
        if (value != null && typeof value === "object") {
            assert.ok(Object.isFrozen(value), JSON.stringify(value));
            Object.values(value).forEach(assertFrozen);
        }
    };

    assertFrozen(result);
    assert.deepEqual(structuredClone(result), result);
    assert.equal("source" in result.requirements[0], false);
});

test("un documento cerrado se lee del disco, y su proyecto sobrevive si se borra", async () => {
    const files = { "principal.clrs": project("P") + requirement("RF-001"), "lib/a.clrs": requirement("RF-002") };
    const closed = { sourceCode: null };

    assert.deepEqual(idsOf(await load(files, "lib/a.clrs", closed)), ["RF-001", "RF-002"]);

    const deleted = await load({ "principal.clrs": files["principal.clrs"] }, "lib/a.clrs", closed);
    assert.deepEqual([idsOf(deleted), namesOf(deleted)], [["RF-001"], ["principal.clrs"]]);

    // Sin proyecto no queda nada que mostrar.
    assert.deepEqual(idsOf(await load({ "b.clrs": requirement("RF-003") }, "b.clrs", closed)), ["RF-003"]);
    await assert.rejects(load({ "b.clrs": requirement("RF-003") }, "c.clrs", closed));
});

test("del disco sólo se vuelve a leer lo que cambió, y manda lo que hay en el editor", async context => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-relectura-"));
    context.after(() => rmSync(directory, { recursive: true, force: true }));

    const file = path.join(directory, "a.clrs");
    let readCount = 0;
    const disk = new NodeSourceResolver();
    const documents = [];
    const resolver = new VSCodeSourceResolver({ vscodeApi: { workspace: { textDocuments: documents } }, diskResolver: disk });
    const service = new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: {
        canonicalize: name => resolver.canonicalize(name), read: name => resolver.read(name), listDirectory: name => resolver.listDirectory(name),
        async readIfChanged(name, stamp) {
            const read = await resolver.readIfChanged(name, stamp);

            readCount += read == null ? 0 : 1;
            return read;
        }
    } });
    const loadNames = async () => (await service.load({
        sourceCode: "/* #proyecto P */", documentName: "p.clrs", sourcePath: path.join(directory, "p.clrs")
    })).requirements.map(({ name }) => name);
    const write = name => writeFileSync(file, requirement("RF-001").replace(/#requisito .*/u, `#requisito ${name}`));

    writeFileSync(path.join(directory, "p.clrs"), "/* #proyecto P */");
    write("Uno");
    assert.deepEqual([await loadNames(), await loadNames(), readCount], [["Uno"], ["Uno"], 1]);

    write("Dos y más");
    assert.deepEqual([await loadNames(), readCount], [["Dos y más"], 2]);

    documents.push({ uri: { scheme: "file", fsPath: file }, getText: () => requirement("RF-001").replace(/#requisito .*/u, "#requisito Sin guardar") });
    assert.deepEqual(await loadNames(), ["Sin guardar"]);
    // Al cerrarlo sin guardar vuelve lo del disco, aunque el archivo no haya cambiado.
    documents.pop();
    assert.deepEqual(await loadNames(), ["Dos y más"]);
});
