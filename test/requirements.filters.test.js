import assert from "node:assert/strict";
import test from "node:test";

import { createSpecificationPdf } from "../frontend/src/requirements/pdf/SpecificationPdf.js";
import { describeContents } from "../frontend/src/requirements/SpecificationText.js";
import {
    countFilters, describeSelection, filterSpecification, listFilterGroups, NO_FILTERS, toggleFilter
} from "../src/api/shared/requirements.js";
import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../src/requirements/SpecificationMarkdown.js";
import { FONTS, ICON, parsePdf, readTexts } from "./fixtures/pdf/PdfReader.js";
import { programReader } from "./support/ProgramReader.js";

const FILES = {
    "/p/principal.clrs": `/* #proyecto Orden */
/*
#id RF-001
#requisito Ordenar una secuencia
#descripcion
    De menor a mayor.
    - Conserva el tamaño.
#prioridad Alta
#estado Nuevo
*/
/*
#id RF-002
#requisito Mostrar
#descripcion Escribe la sucesión ordenada.
#titulo Gestión
    #prioridad media
    #estado En revisión
*/
/*
#id RF-003
#requisito Leer
#descripcion Pide los datos.
#prioridad Alta
#estado Aprobado
*/
/* #implementa RF-001 */
Ordenar(A)
    retornar A
`,
    "/p/lib/b.clrs": `/*
#id RNF-001
#requisito Memoria
#descripcion O(1).
#prioridad Baja
*/
/* #implementa RF-003 */
/* #verifica RF-001 */
Probar()
    escribir 1
`
};

const { specification } = createRequirementSpecification(await new RequirementProjectService({
    readFunctions: source => programReader.readFunctions(source), sourceResolver: new MemorySourceResolver(FILES)
}).load({ sourceCode: FILES["/p/principal.clrs"], documentName: "principal.clrs", sourcePath: "/p/principal.clrs" }));

const filter = change => filterSpecification(specification, { ...NO_FILTERS, ...change });
const idsOf = change => filter(change).requirements.map(({ id }) => id).join(" ");

test("sin filtros es la especificación completa", () => {
    assert.equal(filterSpecification(specification, NO_FILTERS), specification);
    assert.equal(countFilters(NO_FILTERS), 0);
    assert.equal(describeSelection(specification), null);
    // Unos filtros que cumplen todos tampoco la hacen parcial.
    assert.equal(filter({ type: ["Funcional", "No funcional"], text: "  " }), specification);
});

test("basta un valor de cada criterio, y se cumplen todos los criterios", () => {
    assert.equal(idsOf({ priority: ["Alta"] }), "RF-001 RF-003");
    assert.equal(idsOf({ priority: ["Alta", "Media"] }), "RF-001 RF-002 RF-003");
    assert.equal(idsOf({ priority: ["Alta", "Media"], coverage: ["Sin verificar"] }), "RF-002 RF-003");
    assert.equal(idsOf({ coverage: ["Sin implementar"] }), "RF-002 RNF-001");
    assert.equal(idsOf({ type: ["No funcional"] }), "RNF-001");
    assert.equal(idsOf({ state: ["nuevo"], file: ["principal.clrs"] }), "RF-001");
    assert.equal(idsOf({ file: ["lib/b.clrs"], priority: ["Alta"] }), "");
});

test("la búsqueda no distingue mayúsculas ni acentos y pide todas las palabras", () => {
    assert.equal(idsOf({ text: "SUCESION" }), "RF-002");
    assert.equal(idsOf({ text: "rf-00" }), "RF-001 RF-002 RF-003");
    assert.equal(idsOf({ text: " mayor  ordenar tamaño " }), "RF-001");
    // Sólo mira el identificador, el nombre y la descripción.
    assert.equal(idsOf({ text: "gestión" }), "");
    assert.equal(idsOf({ text: "(1)." }), "RNF-001");
});

test("los valores salen del proyecto, en su orden habitual y con su cuenta", () => {
    const list = (filters, requirements = specification.requirements) => Object.fromEntries(
        listFilterGroups(requirements, { ...NO_FILTERS, ...filters }).map(({ title, options }) =>
            [title, options.map(({ value, count, isChosen }) => `${isChosen ? "*" : ""}${value} ${count}`)])
    );

    assert.deepEqual(list({ priority: ["ALTA"] }), {
        Tipo: ["Funcional 3", "No funcional 1"],
        Cobertura: ["Sin implementar 2", "Sin verificar 3"],
        // Primero los que sugiere el editor; los propios, por orden alfabético.
        Estado: ["Aprobado 1", "En revisión 1", "Nuevo 1"],
        Prioridad: ["*Alta 2", "media 1", "Baja 1"],
        Archivo: ["lib/b.clrs 1", "principal.clrs 3"]
    });

    // Lo que no separa nada no se ofrece, salvo la cobertura.
    const [first] = specification.requirements;
    assert.deepEqual(list({}, [first]), { Cobertura: ["Sin implementar 0", "Sin verificar 0"] });
    // Un valor elegido que ya no existe se puede quitar.
    assert.deepEqual(list({ state: ["Viejo"] }, [first]).Estado, ["Nuevo 1", "*Viejo 0"]);
});

test("un valor se marca y se desmarca sin cambiar los demás", () => {
    const one = toggleFilter(NO_FILTERS, "priority", "Alta");
    const two = toggleFilter(one, "priority", "Baja");

    assert.deepEqual([one.priority, two.priority, toggleFilter(two, "priority", "alta").priority], [["Alta"], ["Alta", "Baja"], ["Baja"]]);
    assert.deepEqual([countFilters(two), countFilters({ ...two, text: "x", file: ["a"] })], [1, 2]);
    assert.deepEqual(NO_FILTERS.priority, []);
});

test("un requisito sale del filtro al cambiar su valor en el código", async () => {
    const files = { ...FILES, "/p/principal.clrs": FILES["/p/principal.clrs"].replace("#prioridad Alta\n#estado Nuevo", "#prioridad Baja\n#estado Nuevo") };
    const { specification: changed } = createRequirementSpecification(await new RequirementProjectService({
        readFunctions: source => programReader.readFunctions(source), sourceResolver: new MemorySourceResolver(files)
    }).load({ sourceCode: files["/p/principal.clrs"], documentName: "principal.clrs", sourcePath: "/p/principal.clrs" }));

    assert.deepEqual(filterSpecification(changed, { ...NO_FILTERS, priority: ["Alta"] }).requirements.map(({ id }) => id), ["RF-003"]);
});

const PARTIAL = { text: "a*b* ordenar", priority: ["Media", "Alta"], coverage: ["Sin verificar"] };

test("un archivo parcial dice cuántos requisitos lleva y con qué filtros", async () => {
    const selection = filter({ ...PARTIAL, text: "ordenada" });
    const text = "Selección: 1 de 4 requisitos. Filtros: texto «ordenada»; cobertura «Sin verificar»; prioridad «Alta» o «Media».";

    assert.equal(describeSelection(selection), text);
    assert.equal(describeContents(selection), "1 de 4 requisitos en 2 archivos: 1 funcional");
    assert.ok(createSpecificationMarkdown(selection).startsWith(`# Orden\n\n${text}\n\n## RF-002 · Mostrar\n`));
    // Lo buscado no se interpreta como Markdown.
    assert.match(createSpecificationMarkdown(filter(PARTIAL)), /texto «a\\\*b\\\* ordenar»/u);

    const { pages, fonts } = parsePdf(await createSpecificationPdf({
        specification: selection, product: { name: "CLRS Kit Español", version: "9.9.9" }, icon: ICON, fonts: FONTS
    }));
    const written = pages.flatMap(page => readTexts(page, fonts)).map(item => item.text.trim());

    assert.ok(written.includes("1 de 4"));
    assert.ok(written.join(" ").replace(/\s+/gu, " ").includes("prioridad «Alta» o «Media»."), written.join("|"));
    assert.ok(written.includes("RF-002") && !written.includes("RF-001"));
});
