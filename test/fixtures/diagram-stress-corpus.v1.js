// Programas mucho mayores que los de un curso, para conocer los límites del
// diagramador. Deterministas: ni azar ni reloj. No sustituyen al corpus de
// rendimiento, que sigue siendo la comparación con la referencia.

// Generador congruente: el mismo programa en cualquier equipo.
function sequence(seed) {
    let state = seed;
    return limit => {
        state = Math.imul(state, 1_103_515_245) + 12_345 & 0x7fffffff;
        return (state >>> 8) % limit;
    };
}

const NAMES = ["total", "cuenta", "valor", "limite", "suma", "resto", "promedio", "resultado"];

// Cuerpo con instrucciones, decisiones y ciclos de anchos distintos. Cada función
// sale diferente: dos iguales compartirían el cálculo de su distribución.
function body(next, size, indent) {
    const pad = "    ".repeat(indent);
    const lines = [];
    const name = () => NAMES[next(NAMES.length)];
    const simple = depth => {
        const space = pad + "    ".repeat(depth);
        const choice = next(5);
        return space + (choice === 0 ? `escribir "${name()} de la vuelta ${next(100)}: ", ${name()}`
            : choice === 1 ? `${name()} = (${name()} + ${next(1000)}) * ${name()} - ${next(10)}`
                : `${name()} = ${name()} + ${next(10 ** (1 + next(5)))}`);
    };
    for (let figures = 0; figures < size;) {
        switch (next(8)) {
            case 0:
                lines.push(`${pad}si ${name()} > ${next(500)}`, simple(1), simple(1), `${pad}sino`, simple(1));
                figures += 5;
                break;
            case 1:
                lines.push(`${pad}mientras ${name()} < ${next(500)}`, simple(1), simple(1));
                figures += 3;
                break;
            case 2:
                lines.push(`${pad}para i = 1 hasta ${name()}`, simple(1), `${pad}    si i == ${next(50)}`, simple(2));
                figures += 6;
                break;
            default:
                lines.push(simple(0));
                figures++;
        }
    }
    return lines;
}

const start = pad => NAMES.map((name, i) => `${pad}${name} = ${i}`);

/** Programa con `count` funciones de unas `size` figuras y una Principal que las llama. */
function program(count, size) {
    const next = sequence(count * 31 + size);
    const lines = [];
    for (let i = 0; i < count; i++) {
        lines.push(`Funcion${i}(n)`, ...start("    "), ...body(next, size - NAMES.length - 3, 1), "    retornar total + n", "");
    }
    return [...lines, "Principal()", "    n = 0",
        ...Array.from({ length: count }, (_, i) => `    n = Funcion${i}(n)`), "    escribir n"].join("\n");
}

/** Una sola función con `size` figuras. */
function single(size) {
    const next = sequence(size);
    return ["Principal()", ...start("    "), ...body(next, size - NAMES.length - 3, 1)].join("\n");
}

function branches(count) {
    return ["opcion = 1", "si opcion == 0", '    escribir "Ninguna"',
        ...Array.from({ length: count }, (_, i) => [`sino si opcion == ${i + 1}`, `    escribir "Opción ${i + 1}"`]).flat(),
        "sino", '    escribir "Otra"'].join("\n");
}

function nested(depth) {
    const lines = ["a = 0"];
    for (let i = 0; i < depth; i++) { lines.push("    ".repeat(i) + (i % 2 ? `mientras a < ${i}` : `si a < ${i}`)); }
    return [...lines, "    ".repeat(depth) + "a = a + 1"].join("\n");
}

const cases = [
    ...[[40, 25], [120, 25], [200, 25], [400, 25]].map(([count, size]) => ({ id: `program-${count * size}`, source: program(count, size) })),
    ...[1000, 2000, 5000].map(size => ({ id: `single-${size}`, source: single(size) })),
    ...[5000, 10_000].map(size => ({ id: `linear-${size}`, source: Array(size - 2).fill("a = 1").join("\n"), linear: true })),
    { id: "branches-200", source: branches(200) },
    { id: "nested-60", source: nested(60) }
];

export const diagramStressCorpus = Object.freeze(cases.map(item =>
    Object.freeze({ direction: "TB", connectionStyle: "curved", ...item })));
