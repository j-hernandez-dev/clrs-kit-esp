import assert from "node:assert/strict";
import test from "node:test";

import { loadRequirementProject } from "../src/requirements/RequirementProjectLoader.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../src/requirements/SpecificationMarkdown.js";
import { programReader } from "./support/ProgramReader.js";

async function exportSource(sourceCode) {
    return createSpecificationMarkdown(createRequirementSpecification(
        await loadRequirementProject({ readFunctions: source => programReader.readFunctions(source), sourceCode, documentName: "orden.clrs" })
    ).specification);
}

test("el archivo lleva sólo los títulos, las descripciones y las tablas", async () => {
    const markdown = await exportSource(`/* #proyecto Ordenamiento */
/*
#id RNF-001
#requisito Memoria
#descripcion Usa O(1).
*/
/*
#id RF-001
#requisito Ordenar
#descripcion
    Ordena los enteros
    de menor a mayor.

    Conserva:
    - Las repeticiones.
    - Los negativos.
#prioridad Alta
#titulo Comprobación propia
#cabecera Dato:Contenido
    #criterio Uno
    #entradas
        Dos arreglos:
        - A
        - B
*/
/* #implementa RF-001 */
Ordenar(A)
    retornar A
/*
#verifica RF-001:Aprobada
*/
Probar()
    escribir Ordenar([1])
/* #verifica RF-001:Bien, *sin* a|b */
escribir "a|b"
`);

    assert.equal(markdown, `# Ordenamiento

## RF-001 · Ordenar

Ordena los enteros de menor a mayor.

Conserva:

- Las repeticiones.
- Los negativos.

| Atributo | Valor |
| --- | --- |
| Prioridad | Alta |

### Comprobación propia

| Dato | Contenido |
| --- | --- |
| CA-01 | Uno |
| Entradas | Dos arreglos:<br>- A<br>- B |

### Código relacionado

| Relación | Código |
| --- | --- |
| Implementación | \`Ordenar\` (orden.clrs) |
| Verificación | \`Probar\` (orden.clrs) — Aprobada<br>\`escribir "a\\|b"\` (orden.clrs) — Bien, \\*sin\\* a\\|b |

## RNF-001 · Memoria

Usa O(1).
`);
});

/** Cómo queda un texto en la descripción y en una celda. */
function write(text) {
    const lines = createSpecificationMarkdown({
        title: "T",
        requirements: [{
            id: "RF-001", name: "N", links: [], description: [{ kind: "paragraph", text }],
            tables: [{ title: null, columns: ["A", "B"], rows: [{ attribute: "x", value: [{ kind: "paragraph", text }] }] }]
        }]
    }).split("\n");

    return { paragraph: lines[4], cell: lines[8].slice("| x | ".length, -" |".length) };
}

test("los signos que Markdown interpretaría se conservan como texto", () => {
    for (const [text, expected] of [
        // Lo habitual en un requisito se queda como está.
        ["Para [3, 1, 2] se obtiene A[i] <= A[i + 1].", "Para [3, 1, 2] se obtiene A[i] <= A[i + 1]."],
        ["n_max = a * b - c", "n_max = a * b - c"],
        ["Θ(n²) & 50 % (sí)", "Θ(n²) & 50 % (sí)"],
        // Lo que cambiaría al leerse se marca.
        ["usa *A y *B", "usa \\*A y \\*B"],
        ["__init__", "\\_\\_init\\_\\_"],
        ["~5 a ~6", "\\~5 a \\~6"],
        ["Pila<T> y <br>", "Pila\\<T> y \\<br>"],
        ["escribe &lt;", "escribe \\&lt;"],
        ["f[1](n)", "f[1\\](n)"],
        ["ruta \\*", "ruta \\\\\\*"],
        ["termina en \\", "termina en \\\\"],
        ["un ` suelto", "un \\` suelto"],
        // El código y los enlaces que ya son Markdown se respetan.
        ["usa `a*b` y ``c`d``", "usa `a*b` y ``c`d``"],
        ["ver [enunciado](https://x.test/a_b_c)", "ver [enunciado](https://x.test/a_b_c)"]
    ]) {
        assert.deepEqual(write(text), { paragraph: expected, cell: expected }, text);
    }

    assert.deepEqual(write("a | b"), { paragraph: "a | b", cell: "a \\| b" });
});

test("una dirección con «!» delante sigue siendo un enlace y no una imagen", () => {
    const markdown = createSpecificationMarkdown({ title: "P", requirements: [{
        id: "RF-001", name: "A", description: [{ kind: "paragraph", text: "Mira ![el dibujo](https://a.b/c.png)" }], tables: [], links: []
    }] });

    assert.match(markdown, /Mira \\!\[el dibujo\]\(https:/u);
});

test("un párrafo que empieza como otra cosa sigue siendo un párrafo", () => {
    for (const [text, expected] of [
        ["# no es un título", "\\# no es un título"], ["> 5 elementos", "\\> 5 elementos"], ["- 3 grados", "\\- 3 grados"],
        ["* todo", "\\* todo"], ["1. Primero", "1\\. Primero"], ["12) Doce", "12\\) Doce"], ["---", "\\---"], ["- - -", "\\- - -"],
        ["[x] hecho", "\\[x] hecho"], ["[a]: b", "\\[a]: b"],
        ["#titulo etiqueta", "#titulo etiqueta"], ["-3 grados", "-3 grados"], ["1.5 veces", "1.5 veces"], ["[1, 2] ordenado", "[1, 2] ordenado"]
    ]) {
        assert.equal(write(text).paragraph, expected, text);
    }
});

test("los títulos conservan sus signos finales y lo que falta se nombra", () => {
    const markdown = createSpecificationMarkdown({
        title: "Usar C #",
        requirements: [{ id: null, name: null, description: [], links: [], tables: [{ title: "Paso ##", columns: ["A", "B"], rows: [] }] }]
    });

    assert.equal(markdown, "# Usar C \\#\n\n## Sin identificador · Sin nombre\n\n### Paso \\##\n\n| A | B |\n| --- | --- |\n");
});

test("el código con acentos graves no rompe su marca", () => {
    const markdown = createSpecificationMarkdown({
        title: "T",
        requirements: [{
            id: "RF-001", name: "N", description: [], tables: [],
            links: [{ relation: "implementa", name: "escribir \"`a`\"", fileName: "mi_archivo.clrs" }, { relation: "implementa", name: "`x", fileName: "b.clrs" }]
        }]
    });

    assert.match(markdown, /\| Implementación \| ``escribir "`a`"`` \(mi_archivo\.clrs\)<br>`` `x `` \(b\.clrs\) \|/u);
});
