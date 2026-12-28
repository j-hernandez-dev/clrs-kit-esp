import { contrastExtremes, PAIR_INPUTS } from "./ExtremeCases.js";
import { generateLevelMemoryProgram, generateSizeProgram } from "./RandomBlockPrograms.js";
import { generateOwnerProgram } from "./RandomOwnerPrograms.js";
import { generateNewBlockProgram, generatePointerProgram } from "./RandomPointerPrograms.js";
import { createRandom } from "./RandomPrograms.js";
import { generateMethodProgram, generatePositionProgram } from "./RandomStructurePrograms.js";

/**
 * Programas al azar con `clrs.lib.mem`, y con qué se prueba cada uno.
 *
 * Buscan lo que más fácil es creer sin que sea cierto: que un bloque o un campo siguen como estaban, o que
 * liberar algo es un solo paso. Ninguno cuida que se concluya algo preciso, sino que lo que se afirma se cumpla.
 *
 * `Probar` prepara la memoria y llama a `F`; sólo se mide lo que ocurre entre las dos llamadas a `Marca`.
 */

const list = (size, value) => Array.from({ length: size }, (_, index) => value(index));
/** Todos iguales, todos distintos o uno solo al final. */
const ARRAYS = [size => list(size, () => 3), size => list(size, index => index), size => list(size, index => index === size - 1 ? 3 : 0)];

/** Las entradas de `Probar(A[], x, caso)`: cada caso prepara la memoria de otra forma. `m`: cuánto vale la otra medida. */
const contentInputs = (cases, m = () => 1) => Object.freeze({
    sizes: [12, 24, 48, 96],
    dimensions: ["n", "m"],
    series: [{
        name: "bloques",
        variables: size => ({ n: size, m: m(size) }),
        inputs: size => ARRAYS.flatMap(array => [3, 0, 4 * size * size].flatMap(x => list(cases, kind => [array(size), x, kind])))
    }]
});

/** Las de `Probar(n, k)`, que prepara una lista. */
const LIST_INPUTS = Object.freeze({
    sizes: [16, 48, 144, 432],
    dimensions: ["n"],
    series: [{ name: "n", variables: size => ({ n: size }), inputs: size => [0, 1, 2].flatMap(k => [[size, k], [size + 1, k]]) }]
});

/** Las de `Probar(n, m, caso)`: las medidas de dos bloques, y qué hay en ellos. */
const withContents = series => series.map(({ inputs, ...serie }) => ({
    ...serie, inputs: size => inputs(size).filter(sizes => sizes.every(value => value > 0)).flatMap(sizes => [0, 1, 2].map(kind => [...sizes, kind]))
}));
const BLOCK_INPUTS = Object.freeze({
    ...PAIR_INPUTS,
    series: withContents(PAIR_INPUTS.series),
    byValue: { n: withContents(PAIR_INPUTS.byValue.n), m: withContents(PAIR_INPUTS.byValue.m) }
});

/** Algunos `si` de `F`, y de `R` si hay recursión, pasan a ser la segunda rama de otro: `c` empieza en 0 y casi siempre crece. */
function withBranches({ source, seed, ...program }) {
    const random = createRandom(seed);
    const written = source.replace(/^((?:Vector\.)?[FR]\([^\n]*\n)((?:(?: [^\n]*)?\n)*)/gmu, (_, header, body) =>
        header + body.replace(/^( +)si ([^\n]+)$/gmu, (line, indent, condition) => random() < 0.65 ? line
            : `${indent}si c < 0\n${indent}    escribir c\n${indent}sino si ${condition}`));

    return { ...program, seed, source: written };
}

/**
 * `measures`: qué medida de la entrada es cada campo en las conclusiones. `others`: otros campos de los que puede
 * depender el costo, sin una medida.
 */
export const MEMORY_FAMILIES = Object.freeze([
    {
        name: "punteros", title: "bloques y campos que se cambian por un camino y se usan por otro", count: 40,
        generate: generatePointerProgram, plan: contentInputs(5), measures: { "v.cantidad": "n", "u.cantidad": "m" }
    },
    {
        name: "nuevos", title: "campos de bloques que se acaban de reservar, y de otros que lo parecen", count: 40,
        generate: generateNewBlockProgram, plan: contentInputs(5), measures: { "v.cantidad": "n", "u.cantidad": "m" }
    },
    {
        name: "dueños", title: "bloques que se liberan solos, con todo lo que poseen", count: 40,
        generate: generateOwnerProgram, plan: LIST_INPUTS, measures: {}
    },
    {
        name: "métodos", title: "métodos que se llaman igual y punteros que llevan a varias estructuras", count: 20,
        generate: generateMethodProgram, plan: contentInputs(6),
        measures: { "v.cantidad": "n", "p.a.cantidad": "n", "p.b.cantidad": "n", "p.cantidad": "n" }, others: ["r.otra"]
    },
    {
        name: "posiciones", title: "bloques y arreglos de punteros cuyas posiciones cambian", count: 20,
        // La otra medida es la longitud del arreglo.
        generate: generatePositionProgram, plan: contentInputs(4, size => size), measures: { "s.cantidad": "n" }, others: ["w.edad"]
    },
    {
        name: "cantidades", title: "funciones que trabajan con varios elementos", count: 20,
        generate: generateSizeProgram, plan: BLOCK_INPUTS, measures: {}
    },
    {
        name: "niveles", title: "recursiones que avanzan por un bloque o por un vector", count: 30,
        generate: generateLevelMemoryProgram, plan: contentInputs(3), measures: { "v.cantidad": "n" }
    }
].map(family => ({ ...family, generate: seed => withBranches(family.generate(seed)) })));

/** Lo que se concluye del costo de `F`, contra lo que ocurre al ejecutarla. */
export async function contrastMemoryProgram({ plan, measures, others = [] }, { source }) {
    const { text, checked, findings } = await contrastExtremes(source, plan, { driver: "Probar", marker: "Marca", names: measures });
    const known = new Set(["O", "Θ", "Ω", "log", "min", "max", ...plan.dimensions, ...Object.keys(measures), ...others]);
    const strange = new Set((text.match(/[\p{L}_][\p{L}\p{N}_.]*/gu) ?? []).filter(name => !known.has(name)));

    return { text, checked, findings: [...findings, ...[...strange].map(name => `Depende de «${name}», que F no recibe.`)] };
}
