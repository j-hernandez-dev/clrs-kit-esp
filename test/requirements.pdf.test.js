import assert from "node:assert/strict";
import test from "node:test";

import { decodeGeneratedPdf } from "../extension/security/GeneratedPdf.js";
import { createSpecificationPdf } from "../frontend/src/requirements/pdf/SpecificationPdf.js";
import { loadRequirementProject } from "../src/requirements/RequirementProjectLoader.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import { FONTS, ICON, parsePdf, readTexts } from "./fixtures/pdf/PdfReader.js";
import { programReader } from "./support/ProgramReader.js";

const requirement = (id, name, body = "") => `/*\n#id ${id}\n#requisito ${name}\n#descripcion Texto de ${id}.\n${body}*/\n`;

async function exportSource(sourceCode) {
    const { specification } = createRequirementSpecification(
        await loadRequirementProject({ readFunctions: source => programReader.readFunctions(source), sourceCode, documentName: "orden.clrs" })
    );

    return createSpecificationPdf({
        specification, product: { name: "CLRS Kit Español", version: "9.9.9" }, icon: ICON, fonts: FONTS,
        created: new Date(2026, 0, 2, 3, 4, 5)
    });
}

/** Los textos de cada página, de arriba abajo, sin el encabezado ni el pie. */
async function readPages(sourceCode) {
    const { pages, fonts } = parsePdf(await exportSource(sourceCode));

    return pages.map(page => readTexts(page, fonts).filter(({ y }) => y < 765 && y > 40).map(({ text }) => text.trim()));
}

const COMPLETE = `/* #proyecto Ordenamiento */
${requirement("RF-001", "Ordenar", `#prioridad Alta
#titulo Gestión
#cabecera Dato:Contenido
    #estado Nuevo
#titulo Verificación
    #criterio Uno
    #criterio
        - Dos
        - Tres
`)}${requirement("RNF-001", "Memoria")}
/*
#implementa RF-001
#implementa RNF-001
*/
Ordenar(A)
    retornar A
/* #verifica RF-001 */
Probar()
    escribir 1
`;

test("el PDF tiene la portada del proyecto y tres niveles de título", async () => {
    const [page, ...rest] = await readPages(COMPLETE);
    const text = [page, ...rest].flat();
    const expectInOrder = expected => {
        let from = 0;
        for (const item of expected) {
            const index = text.indexOf(item, from);
            assert.ok(index >= 0, `Falta «${item}» después de «${text[from - 1]}»`);
            from = index + 1;
        }
    };

    expectInOrder(["ESPECIFICACIÓN DE REQUISITOS", "Ordenamiento"]);
    expectInOrder(["Requisitos", "2", "Funcionales", "1", "No funcionales", "1", "Archivos", "1", "Fecha", "Extensión"]);
    // La tabla sin sección no lleva título; las demás se numeran desde uno en cada requisito.
    expectInOrder([
        "FUNCIONAL", "RF-001", "Ordenar", "Texto de RF-001.", "Atributo", "Valor", "Prioridad", "Alta",
        "1. Gestión", "Dato", "Contenido", "Estado", "Nuevo", "2. Verificación", "CA-01", "Uno", "CA-02",
        "3. Código relacionado", "Relación", "Implementación", "Verificación",
        "NO FUNCIONAL", "RNF-001", "Memoria", "1. Código relacionado"
    ]);
    for (const expected of ["Dos", "Tres", "Probar", "orden.clrs"]) {
        assert.ok(text.includes(expected), expected);
    }
    // La línea del código cambia al editar: no va en un documento que se guarda.
    assert.ok(!text.some(item => /línea \d/u.test(item)));
});

test("el PDF es un archivo válido, reproducible y con los datos del proyecto", async () => {
    const bytes = await exportSource(COMPLETE);
    const { text, pages, fonts } = parsePdf(bytes);

    assert.deepEqual(decodeGeneratedPdf(Buffer.from(bytes).toString("base64")), Buffer.from(bytes));
    assert.deepEqual(await exportSource(COMPLETE), bytes);
    assert.match(text, /\/Title <FEFF/u);
    for (const page of pages) {
        const texts = readTexts(page, fonts).map(item => item.text);
        for (const expected of ["CLRS Kit Español", "Especificación de requisitos", "Ordenamiento", "2 requisitos"]) {
            assert.ok(texts.includes(expected), expected);
        }
    }
});

/** Los enlaces de cada página: el texto que cubren y a dónde llevan. */
function readLinks(bytes) {
    const { text, objects, pages, fonts } = parsePdf(bytes);
    const numbers = objects.flatMap(({ dictionary }, index) => /\/Type \/Page /u.test(dictionary) ? [index + 1] : []);

    return numbers.flatMap((number, index) => {
        const texts = readTexts(pages[index], fonts);
        const annotations = /\/Annots \[([^\]]*)\]/u.exec(objects[number - 1].dictionary)?.[1].match(/\d+(?= 0 R)/gu) ?? [];

        assert.doesNotMatch(text, /\/(?:URI|A) /u, "Sólo hay enlaces dentro del documento.");
        return annotations.map(id => {
            const [, box, page, top] = /\/Rect \[([^\]]+)\].*\/Dest \[(\d+) 0 R \/XYZ null ([\d.]+) null\]/u.exec(objects[id - 1].dictionary);
            const [left, bottom, right, upper] = box.split(" ").map(Number);
            const covered = texts.find(({ x, y, width }) =>
                Math.abs(x - left) < 0.5 && Math.abs(x + width - right) < 0.5 && y > bottom && y < upper);

            return { page: index + 1, text: covered?.text, target: numbers.indexOf(Number(page)) + 1, top: Number(top) };
        });
    });
}

test("los identificadores de las dependencias llevan a su requisito", async () => {
    const filler = Array.from({ length: 60 }, (_, index) => `    - Línea ${index}\n`).join("");
    const source = requirement("RF-001", "Uno", `#dependencias\n    - RF-002 y RNF-001 por el formato\n    - RF-009\n`) +
        `/*\n#id RF-002\n#requisito Dos\n#descripcion\n${filler}#dependencias RF-001\n*/\n` +
        requirement("RNF-001", "Tres", "#fuente RF-001 no se enlaza fuera de las dependencias\n");
    const bytes = await exportSource(source);
    const links = readLinks(bytes);
    const { pages, fonts } = parsePdf(bytes);

    assert.deepEqual(links.map(({ text }) => text), ["RF-002", "RNF-001", "RF-001"], "El que no existe no se enlaza.");
    for (const { text, target, top } of links) {
        // El destino es el recuadro con el título del requisito.
        const title = readTexts(pages[target - 1], fonts).find(item => item.text.startsWith(text) && item.y < top && item.y > top - 50);
        assert.ok(title, `${text} en la página ${target}`);
    }
    assert.ok(links[1].target > links[1].page, "También entre páginas.");
    assert.doesNotThrow(() => decodeGeneratedPdf(Buffer.from(bytes).toString("base64")));
});

test("un requisito que los filtros ocultan no se enlaza", async () => {
    const { specification } = createRequirementSpecification(await loadRequirementProject({
        readFunctions: source => programReader.readFunctions(source),
        sourceCode: requirement("RF-001", "Uno", "#dependencias RF-002\n") + requirement("RF-002", "Dos"), documentName: "a.clrs"
    }));
    const create = requirements => createSpecificationPdf({
        specification: { ...specification, requirements }, product: { name: "CLRS", version: "1" }, icon: ICON, fonts: FONTS
    });

    assert.equal(readLinks(await create(specification.requirements)).length, 1);
    assert.deepEqual(readLinks(await create(specification.requirements.slice(0, 1))), []);
});

test("el resultado de una prueba acompaña a su función", async () => {
    const text = (await readPages(`${requirement("RF-001", "Uno")}/* #verifica RF-001:Aprobada */\nA()\n    escribir 1\n` +
        "/* #verifica RF-001:Correcto con <1> aviso */\nB()\n    escribir 1\n/* #verifica RF-001 */\nC()\n    escribir 1\n")).flat();
    const place = text.indexOf("Verificación");

    assert.deepEqual(text.slice(place + 1).filter(item => /^(?:[ABC]|Aprobada|Correcto.*)$/u.test(item)), ["A", "Aprobada", "B", "Correcto con <1> aviso", "C"]);
});

test("una tabla que no cabe continúa en otra página con sus encabezados", async () => {
    const criteria = Array.from({ length: 70 }, (_, index) => `    #criterio Resultado ${index + 1}.\n`).join("");
    const pages = await readPages(requirement("RF-001", "Uno", `#titulo Verificación\n#cabecera Criterio:Esperado\n${criteria}`));

    assert.ok(pages.length >= 3);
    pages.forEach((page, index) => {
        assert.equal(page.filter(text => text === "Esperado").length, 1, `Página ${index + 1}`);
        if (index > 0) {
            assert.deepEqual(page.slice(0, 2), ["Criterio", "Esperado"]);
        }
    });
    const results = pages.flat().filter(text => text.startsWith("Resultado"));
    assert.deepEqual(results, Array.from({ length: 70 }, (_, index) => `Resultado ${index + 1}.`));
});

test("una celda más alta que la página se reparte sin perder texto", async () => {
    const items = Array.from({ length: 120 }, (_, index) => `        - Elemento ${index + 1}\n`).join("");
    const pages = await readPages(requirement("RF-001", "Uno", `#titulo datos\n    #entradas\n${items}`));

    assert.equal(pages.flat().filter(text => text.startsWith("Elemento")).length, 120);
    assert.equal(pages.flat().filter(text => text === "Entradas").length, 1);
    pages.forEach(page => assert.ok(page.length > 2, "Ninguna página queda sólo con los encabezados."));
});

test("un título nunca queda solo al final de una página", async () => {
    // Con distinta cantidad de texto antes, el corte cae en todos los sitios.
    for (let lines = 0; lines < 40; lines += 1) {
        const before = Array.from({ length: lines }, (_, index) => `    - Línea ${index}\n`).join("");
        const pages = await readPages(`/*\n#id RF-001\n#requisito Uno\n#descripcion\n${before || "    x\n"}*/\n` +
            requirement("RF-002", "Dos", "#titulo Gestión\n    #estado Nuevo\n"));
        const pageOf = text => pages.findIndex(page => page.includes(text));

        assert.equal(pageOf("RF-002"), pageOf("Texto de RF-002."), `Requisito, con ${lines} líneas`);
        assert.equal(pageOf("1. Gestión"), pageOf("Nuevo"), `Sección, con ${lines} líneas`);
    }
});

test("los textos largos se reparten dentro de los márgenes y no se cortan", async () => {
    const long = Array.from({ length: 30 }, (_, index) => `palabra${index}`).join(" ");
    const source = `/* #proyecto ${long} */\n/*\n#id RF-001\n#requisito ${long}\n#descripcion ${long}\n#titulo ${long}\n#cabecera ${long}:${long}\n` +
        `    #extra ${long}\n        ${"x".repeat(300)}\n*/\n`;
    const { pages, fonts } = parsePdf(await exportSource(source));
    const texts = pages.flatMap(page => readTexts(page, fonts));

    for (const { x, width, text } of texts) {
        assert.ok(x >= 48 - 0.01 && x + width <= 595.28 - 48 + 0.01, text);
    }
    // Proyecto, nombre, descripción, sección, dos encabezados y atributo.
    const written = texts.filter(({ y }) => y < 765 && y > 40).map(({ text }) => text).join(" ");
    assert.equal(written.match(/palabra29\b/giu).length, 7);
    assert.equal(written.match(/\bx+\b/gu).join("").length, 300);
});

test("un requisito incompleto también se exporta", async () => {
    const [page] = await readPages("/*\n#id RF-1\n#descripcion Texto → 漢.\n*/\n/* #requisito Solo */\n");

    for (const expected of ["IDENTIFICADOR NO VÁLIDO", "RF-1", "Sin nombre", "Sin identificador", "Solo"]) {
        assert.ok(page.includes(expected), expected);
    }
});
