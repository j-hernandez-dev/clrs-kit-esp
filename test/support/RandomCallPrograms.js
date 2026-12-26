/**
 * Programas al azar cuyo costo depende de cómo se combinan funciones y valores.
 *
 * `generateRandomProgram` escribe una sola función. Los de aquí añaden lo que
 * aquélla no cubre: auxiliares que leen, ordenan o alargan el arreglo, datos que
 * quien llama fija antes, parámetros que se reasignan en ciclos y ramas, copias
 * del valor original, argumentos que pueden ser negativos y recursiones con un
 * segundo parámetro.
 */

const ARRAY_HELPERS = Object.freeze({
    BUSCAR: [
        "BUSCAR(A[], x)",
        "    para i = 0 hasta Longitud(A) - 1",
        "        si A[i] == x",
        "            retornar i",
        "    retornar -1"
    ],
    BUSCAREC: [
        "BUSCAREC(A[], x, i)",
        "    si i >= Longitud(A)",
        "        retornar -1",
        "    si A[i] == x",
        "        retornar i",
        "    retornar BUSCAREC(A, x, i + 1)"
    ],
    RECORRER: [
        "RECORRER(A[])",
        "    s = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        s = s + 1",
        "    retornar s"
    ],
    PRIMERO: [
        "PRIMERO(A[], x)",
        "    si A[0] == x",
        "        retornar 0",
        "    retornar RECORRER(A)"
    ],
    DISTINTO: [
        "DISTINTO(A[], x)",
        "    si A[0] != x",
        "        retornar 0",
        "    retornar RECORRER(A)"
    ],
    SELECTOR: [
        "SELECTOR(A[], todo)",
        "    si todo",
        "        retornar RECORRER(A)",
        "    retornar 0"
    ],
    INSERCION: [
        "INSERCION(A[])",
        "    para j = 1 hasta Longitud(A) - 1",
        "        t = A[j]",
        "        i = j - 1",
        "        mientras i >= 0 y A[i] > t",
        "            A[i + 1] = A[i]",
        "            i = i - 1",
        "        A[i + 1] = t",
        "    retornar 0"
    ],
    CRECER: [
        "CRECER(A[])",
        "    n = Longitud(A)",
        "    para i = 1 hasta n",
        "        Agregar(A, 3)",
        "    retornar 0"
    ]
});

const SIZE_HELPERS = Object.freeze({
    HASTA: ["HASTA(k)", "    s = 0", "    para j = 1 hasta k", "        s = s + 1", "    retornar s"],
    DESDE: ["DESDE(k)", "    s = 0", "    para j = k hasta 10", "        s = s + 1", "    retornar s"],
    ENTRE: ["ENTRE(a, b)", "    s = 0", "    para j = a hasta b", "        s = s + 1", "    retornar s"],
    DIGITOS: [
        "DIGITOS(k)", "    s = 0", "    mientras k > 1", "        k = Piso(k / 2)", "        s = s + 1", "    retornar s"
    ],
    BAJAR: [
        "BAJAR(k, t)",
        "    si k <= 0",
        "        retornar 0",
        "    retornar BAJAR(k - 1, t) + HASTA(t)"
    ],
    PARTIR: [
        "PARTIR(k, t)",
        "    si k <= 1",
        "        retornar 0",
        "    retornar PARTIR(Piso(k / 2), t) + HASTA(t)"
    ],
    DIVIDIR: [
        "DIVIDIR(k, t)",
        "    si k <= 1",
        "        retornar 0",
        "    retornar DIVIDIR(Piso(k / 2), t) + DIVIDIR(Piso(k / 2), t) + HASTA(t)"
    ],
    MENGUAR: [
        "MENGUAR(k, t)",
        "    si k <= 0",
        "        retornar 0",
        "    retornar MENGUAR(k - 1, t - 1) + HASTA(t)"
    ]
});

/** Funciones que otra necesita. */
const DEPENDENCIES = Object.freeze({
    PRIMERO: "RECORRER", DISTINTO: "RECORRER", SELECTOR: "RECORRER",
    BAJAR: "HASTA", PARTIR: "HASTA", DIVIDIR: "HASTA", MENGUAR: "HASTA"
});

/** `F(A[], x)` con auxiliares que comparten el arreglo. */
export function generateArrayCallProgram(seed) {
    const writer = programWriter(seed, ARRAY_HELPERS);
    const { pick, chance, use, write } = writer;
    const value = () => pick(["x", "x", "x", "3", "A[0]", "A[Longitud(A) - 1]"]);
    const call = () => pick([
        () => `BUSCAR(A, ${value()})`,
        () => `BUSCAREC(A, ${value()}, 0)`,
        () => "RECORRER(A)",
        () => `PRIMERO(A, ${value()})`,
        () => `DISTINTO(A, ${value()})`,
        () => `SELECTOR(A, ${pick(["VERDAD", "FALSO", "x > 0", "x <= 0", "A[0] == x"])})`
    ])();
    const effect = () => pick([
        "A[0] = x", "A[0] = 3", "A[Longitud(A) - 1] = x", "Ordenar(A)", "Invertir(A)", "Agregar(A, x)",
        "x = A[0]", "x = 3", "c = c + INSERCION(A)", "c = c + CRECER(A)"
    ]);
    const statement = (depth, budget) => {
        const kind = writer.random();

        if (budget > 0 && kind < 0.2) {
            write(depth, `si ${pick(["A[0] == x", "A[0] > x", "x > 0", "Longitud(A) > 4"])}`);

            if (chance(0.3)) {
                write(depth + 1, "retornar c");
            } else {
                block(depth + 1, budget - 1);
            }
        } else if (budget > 0 && kind < 0.35) {
            const index = writer.fresh("i");

            write(depth, pick([
                `para ${index} = 0 hasta Longitud(A) - 1`,
                `para ${index} = 1 hasta 3`,
                `para ${index} = 1 hasta Logaritmo2(Longitud(A))`
            ]));
            block(depth + 1, budget - 1);
        } else if (kind < 0.6) {
            write(depth, use(effect()));
        } else {
            write(depth, use(`c = c + ${call()}`));
        }
    };
    const block = (depth, budget) => {
        for (let count = 1 + Math.floor(writer.random() * 2); count > 0; count--) {
            statement(depth, budget);
        }
    };

    // Un efecto justo antes de una llamada es lo que más pone a prueba qué
    // datos recibe: los programas son cortos para que nada lo oculte.
    if (chance(0.6)) {
        write(1, use(effect()));
    }

    block(1, 1);

    return writer.finish("F(A[], x)", seed);
}

/** `F(n, m)` con ciclos que cambian sus parámetros y recursiones de dos. */
export function generateSizeCallProgram(seed) {
    const writer = programWriter(seed, SIZE_HELPERS);
    const { pick, chance, use, write } = writer;
    const locals = [];
    const atom = () => pick(["n", "m", "n", "m", ...locals]);
    const expression = () => {
        const [a, b] = [atom(), atom()];

        return pick([
            a, a, a, `${a} - 1`, `Piso(${a} / 2)`, `2 * ${a}`, `${a} - ${b}`, `${a} + ${b}`,
            `Minimo(${a}, ${b})`, `Maximo(${a}, ${b})`, `Absoluto(${a} - ${b})`, `5 - ${a}`
        ]);
    };
    const call = () => pick([
        () => `HASTA(${expression()})`,
        () => `DESDE(${expression()})`,
        () => `ENTRE(${expression()}, ${expression()})`,
        () => `DIGITOS(${expression()})`,
        () => `BAJAR(${expression()}, ${expression()})`,
        () => `PARTIR(${expression()}, ${expression()})`,
        () => `DIVIDIR(${expression()}, ${expression()})`,
        () => `MENGUAR(${expression()}, ${expression()})`
    ])();
    const statement = (depth, budget, inLoop) => {
        const kind = writer.random();

        if (budget > 0 && kind < 0.3) {
            const index = writer.fresh("i");

            write(depth, pick([
                `para ${index} = 1 hasta ${expression()}`,
                `para ${index} = ${expression()} bajahasta 1`,
                `para ${index} = 1 hasta ${expression()} paso 2`
            ]));
            locals.push(index);

            if (chance(0.3)) {
                write(depth + 1, `si ${index} % 2 == 0`);
                write(depth + 2, use(`c = c + ${call()}`));
            }

            block(depth + 1, budget - 1, true);
            locals.splice(locals.indexOf(index), 1);
        } else if (budget > 0 && kind < 0.45) {
            const control = writer.fresh("w");
            const grows = chance(0.5);

            write(depth, `${control} = ${grows ? 1 : atom()}`);
            write(depth, grows ? `mientras ${control} < ${atom()}` : `mientras ${control} > 1`);
            locals.push(control);
            block(depth + 1, budget - 1, true);
            locals.splice(locals.indexOf(control), 1);
            write(depth + 1, `${control} = ` + (grows
                ? pick([`${control} * 2`, `${control} + 1`])
                : pick([`Piso(${control} / 2)`, `${control} - 1`])));

            if (chance(0.4)) {
                locals.push(control);
            }
        } else if (kind < 0.62) {
            const name = pick(["n", "m"]);

            write(depth, `${name} = ` + (inLoop
                ? pick([`Piso(${name} / 2)`, `${name} - 1`, `${name} + 1`])
                : pick([`Piso(${name} / 2)`, `${name} + ${atom()}`, `2 * ${name}`, `Maximo(${name}, ${atom()})`])));
        } else if (kind < 0.72 && !inLoop) {
            const name = writer.fresh("v");

            write(depth, `${name} = ${expression()}`);
            locals.push(name);
        } else {
            write(depth, use(`c = c + ${call()}`));
        }
    };
    const block = (depth, budget, inLoop) => {
        const visible = [...locals];

        for (let count = 1 + Math.floor(writer.random() * 2); count > 0; count--) {
            statement(depth, budget, inLoop);
        }

        if (inLoop) {
            locals.length = 0;
            locals.push(...visible);
        }
    };

    block(1, 2, false);
    statement(1, 2, false);

    return writer.finish("F(n, m)", seed);
}

/**
 * Recursiones cuyo trabajo depende de un dato que puede cambiar en cada nivel:
 * la ordenación por inserción recursiva sólo mueve elementos si hace falta, y
 * `R(n - 1, 0)` no repite lo que hizo `R(n, m)`.
 *
 * @param {number} seed
 * @param {"array"|"sizes"} input `F(A[], x)` o `F(n, m)`.
 */
export function generateLevelProgram(seed, input) {
    const { pick, chance, write, finish } = programWriter(seed, {});
    const array = input === "array";
    const datum = array ? "x" : "m";
    const passed = () => pick([
        datum, datum, datum, "0", "1", `${datum} + 1`, `${datum} - 1`, `Piso(${datum} / 2)`, "n",
        ...(array ? ["A[0]", "A[n - 1]"] : [`${datum} - n`])
    ]);
    const pass = passed();
    const condition = () => pick([
        `${datum} > 0`, `${datum} > 5`, `${datum} <= 0`, `${datum} % 2 == 0`, `${datum} == n`,
        ...(array ? [`A[0] == ${datum}`, `A[0] != ${datum}`, `A[n - 1] > ${datum}`, `A[n - 1] == ${datum}`] : [])
    ]);
    const work = depth => {
        const kind = pick(array ? ["n", "search", "shift", "none"] : ["n", datum, "until", "none"]);

        if (kind === "search") {
            write(depth, "i = 0");
            write(depth, `mientras i < n y A[i] != ${datum}`);
            write(depth + 1, "i = i + 1");
        } else if (kind === "shift") {
            write(depth, "t = A[n - 1]");
            write(depth, "i = n - 2");
            write(depth, "mientras i >= 0 y A[i] > t");
            write(depth + 1, "A[i + 1] = A[i]");
            write(depth + 1, "i = i - 1");
            write(depth, "A[i + 1] = t");
        } else if (kind === "until") {
            write(depth, `para i = ${datum} hasta 10`);
            write(depth + 1, "c = c + 1");
        } else if (kind !== "none") {
            write(depth, `para i = 1 hasta ${kind}`);
            write(depth + 1, "c = c + 1");
        } else {
            write(depth, "c = c + 1");
        }
    };
    const optional = () => {
        if (chance(0.7)) {
            write(1, `si ${condition()}`);
            work(2);

            if (chance(0.3)) {
                write(1, "sino");
                work(2);
            }
        } else {
            work(1);
        }
    };
    const size = pick(["n - 1", "n - 1", "Piso(n / 2)"]);
    // Con `S` en medio, la recursión es de dos funciones que se llaman entre sí.
    const relayed = chance(0.2);
    const call = () => `${relayed ? "S" : "R"}(${array ? "A, " : ""}${size}, ${pass})`;
    const parameters = array ? "A[], n, x" : "n, m";
    const relay = relayed
        ? [
            "",
            `S(${parameters})`,
            "    si n <= 0",
            "        retornar 0",
            `    retornar R(${array ? "A, " : ""}n - 1, ${passed()})`
        ]
        : [];

    write(1, size === "n - 1" ? "si n <= 0" : "si n <= 1");
    write(2, "retornar 0");
    write(1, "c = 0");

    if (chance(0.5)) {
        optional();
    }

    if (array && chance(0.25)) {
        write(1, pick(["A[0] = x", "A[0] = 0", "A[n - 1] = x", "Invertir(A)", "x = A[0]"]));
    }

    write(1, `c = c + ${call()}`);

    if (chance(0.35)) {
        if (chance(0.6)) {
            write(1, `si ${condition()}`);
            write(2, `c = c + ${call()}`);
        } else if (size !== "n - 1") {
            write(1, `c = c + ${call()}`);
        }
    }

    if (chance(0.6)) {
        optional();
    }

    // Quien la llama puede fijar el dato o darle algo que no crece.
    const given = chance(0.6) ? datum : pick(["0", "3", "7", ...(array
        ? ["A[0]", "x + 1", "Longitud(A)"]
        : ["5 - n", "2 * m", "n - m", "Piso(m / 2)"])]);

    return finish(`R(${parameters})`, seed, [...relay, "", ...(array
        ? ["F(A[], x)", `    retornar R(A, Longitud(A), ${given})`]
        : ["F(n, m)", `    retornar R(n, ${given})`])]);
}

function programWriter(seed, helpers) {
    let state = Math.imul(seed, 2654435761) >>> 0 || 1;
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

        return state / 2 ** 32;
    };
    const lines = [];
    const used = new Set();
    let names = 0;

    for (let skipped = 0; skipped < 4; skipped++) {
        random();
    }

    return {
        random,
        pick: items => items[Math.floor(random() * items.length)],
        chance: probability => random() < probability,
        fresh: prefix => `${prefix}${++names}`,
        write: (depth, text) => lines.push("    ".repeat(depth) + text),
        /** Anota los auxiliares que menciona una instrucción. */
        use(text) {
            for (const name of Object.keys(helpers)) {
                if (text.includes(`${name}(`)) {
                    used.add(DEPENDENCIES[name]).add(name);
                }
            }

            used.delete(undefined);

            return text;
        },
        finish: (header, seed, caller = null) => Object.freeze({
            seed,
            functionName: "F",
            source: [
                ...[...used].flatMap(name => [...helpers[name], ""]),
                header, ...(caller == null ? ["    c = 0"] : []), ...lines, "    retornar c",
                ...(caller ?? [])
            ].join("\n")
        })
    };
}
