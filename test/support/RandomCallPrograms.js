/**
 * Programas al azar cuyo costo depende de cómo se combinan funciones y valores.
 *
 * `generateRandomProgram` escribe una sola función. Los de aquí añaden lo que
 * aquélla no cubre: auxiliares que leen, ordenan o alargan el arreglo, datos que
 * quien llama fija antes, parámetros que se reasignan en ciclos y ramas, copias
 * del valor original, argumentos que pueden ser negativos, recursiones con un
 * segundo parámetro y trabajo que sólo existe con valores pequeños.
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

const SHARED_ARRAY_HELPERS = Object.freeze({
    MISMO: ["MISMO(X[])", "    retornar X"],
    ELEGIR: ["ELEGIR(X[], Y[], k)", "    si k > 0", "        retornar X", "    retornar Y"],
    LLENAR: ["LLENAR(X[], v)", "    para i = 0 hasta Longitud(X) - 1", "        X[i] = v", "    retornar 0"],
    PONER: ["PONER(X[], v)", "    X[0] = v", "    retornar 0"],
    DENTRO: ["DENTRO(M[][], v)", "    M[0][0] = v", "    retornar 0"],
    HALLAR: [
        "HALLAR(X[], v)", "    para i = 0 hasta Longitud(X) - 1", "        si X[i] == v", "            retornar i", "    retornar -1"
    ]
});

/** `F(A[], x)` que escribe en el arreglo con un nombre y lo lee con otro. */
export function generateSharedArrayProgram(seed) {
    const writer = programWriter(seed, SHARED_ARRAY_HELPERS);
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    /** Con qué se llega al arreglo, o a una copia suya, y los arreglos que lo contienen. */
    const names = ["A"];
    const boxes = [];
    const last = "Longitud(A) - 1";
    const value = () => pick(["x", "x", "x + 1", "0", "A[0]", `${pick(names)}[0]`]);
    const rename = depth => {
        const name = fresh("q");

        write(depth, `${name} = ${pick([
            pick(names), pick(names), `Copiar(${pick(names)})`, `MISMO(${pick(names)})`,
            `ELEGIR(${pick(names)}, ${pick(names)}, x)`, boxes.length > 0 ? `${pick(boxes)}[0]` : pick(names)
        ])}`);
        names.push(name);
    };
    const change = depth => pick([
        () => write(depth, `${pick(names)}[${pick(["0", last])}] = ${value()}`),
        () => {
            const index = fresh("i");

            write(depth, `para ${index} = 0 hasta ${last}`);
            write(depth + 1, `${pick(names)}[${index}] = ${value()}`);
        },
        () => write(depth, `c = c + ${pick(["LLENAR", "PONER"])}(${pick(names)}, ${value()})`),
        () => {
            const box = fresh("b");

            write(depth, `${box} = [${pick(names)}, ${pick(names)}]`);
            boxes.push(box);
        },
        () => {
            if (boxes.length === 0) {
                rename(depth);
            } else {
                write(depth, pick([
                    `${pick(boxes)}[${pick(["0", "1"])}][0] = ${value()}`, `c = c + DENTRO(${pick(boxes)}, ${value()})`
                ]));
            }
        },
        () => rename(depth)
    ])();
    const search = (depth, name, operator, wanted) => {
        const [turn, index] = [fresh("i"), fresh("i")];

        pick([
            ...Array(3).fill(() => {
                write(depth, `para ${turn} = 0 hasta ${last}`);
                write(depth + 1, `para ${index} = 0 hasta ${last}`);
                write(depth + 2, `si ${name}[${pick([index, index, "0"])}] ${operator} ${wanted}`);
                write(depth + 3, "retornar c");
            }),
            () => {
                write(depth, `para ${index} = 0 hasta ${last}`);
                write(depth + 1, `si ${name}[${pick([index, "0"])}] ${operator} ${wanted}`);
                write(depth + 2, "retornar c");
            },
            () => write(depth, `c = c + HALLAR(${name}, ${wanted})`),
            () => {
                write(depth, `si ${name}[0] ${operator} ${wanted}`);
                write(depth + 1, `para ${index} = 1 hasta ${last}`);
                write(depth + 2, "c = c + 1");
            }
        ])();
    };

    rename(1);

    for (let count = pick([0, 1, 1, 2]); count > 0; count--) {
        change(1);
    }
    // Lo que más engaña: todo el arreglo recibe con un nombre un valor, y con otro se busca uno distinto.
    if (chance(0.7)) {
        const [one, other] = [pick(names), pick(names)];
        const [operator, filled] = pick([["==", "x + 1"], ["==", "x + 1"], ["!=", "x"], ["<", "x + 1"]]);

        if (chance(0.3)) {
            write(1, `c = c + LLENAR(${one}, ${filled})`);
        } else {
            const index = fresh("i");

            write(1, `para ${index} = ${pick(["0", "0", "1"])} hasta ${last}`);
            write(2, `${one}[${index}] = ${filled}`);
        }
        if (chance(0.3)) {
            change(1);
        }

        search(1, other, operator, "x");
    } else {
        search(1, pick(names), pick(["==", "!=", ">"]), pick(["x", "x", "A[0]", `${pick(names)}[0]`]));
    }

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

/**
 * `F(n, m)` cuyo trabajo está en las primeras vueltas de un ciclo o en los últimos
 * niveles de una recursión: casos base que recorren `m`, ramas como `si k == 1` y
 * ciclos de `k` a 4. Con valores grandes no cuestan nada, y ahí es fácil perderlos.
 *
 * @param {number} seed
 */
export function generateFinalLevelProgram(seed) {
    const { pick, chance, write, finish } = programWriter(seed, {});
    const count = (depth, limit) => {
        write(depth, `para h = 1 hasta ${limit}`);
        write(depth + 1, "c = c + 1");
    };
    // Trabajo que sólo se hace, o sólo se omite, con un valor pequeño de `name`.
    const work = (depth, name) => {
        const kind = pick(["si", "si", "desde", "resta", "mientras"]);

        if (kind === "si") {
            write(depth, `si ${pick([
                `${name} == 1`, `${name} < 4`, `${name} <= 2`, `no (${name} > 3)`,
                `${name} > 3`, `${name} % 2 == 0`, `${name} < 4 y m > 2`
            ])}`);
        } else if (kind === "mientras") {
            write(depth, `g = ${name}`);
            write(depth, "mientras g < 4");
            write(depth + 1, "g = g + 1");
        } else {
            write(depth, `para g = ${kind === "desde" ? `${name} hasta 4` : `1 hasta 4 - ${name}`}`);
        }

        count(depth + 1, pick(["m", "m", "m", name, "4", `${name} * ${name}`]));
    };

    if (chance(0.4)) {
        const range = pick(["para i = 1 hasta n", "para i = n bajahasta 1", "para i = 1 hasta n paso 2"]);

        write(1, "c = 0");

        if (chance(0.5)) {
            write(1, range);
            work(2, "i");
            write(1, "retornar c");

            return finish("F(n, m)", seed, []);
        }

        work(1, "k");

        return finish("G(k, m)", seed, [
            "", "F(n, m)", "    c = 0", `    ${range}`, "        c = c + G(i, m)", "    retornar c"
        ]);
    }

    const halves = chance(0.6);
    const next = halves ? "Piso(k / 2)" : "k - 1";
    const isBase = `si k <= ${halves ? 1 : 0}`;
    // Con `S` en medio, la recursión es de dos funciones que se llaman entre sí.
    const relayed = chance(0.25);
    const call = `c = c + ${relayed ? "S" : "R"}(${next}, m)`;
    const relay = [
        "", "S(k, m)", "    c = 0", `    ${isBase}`,
        ...(chance(0.5) ? ["        para h = 1 hasta m", "            c = c + 1"] : []),
        "        retornar c", `    retornar R(${next}, m) + 1`
    ];

    write(1, "c = 0");
    write(1, isBase);

    if (chance(0.5)) {
        count(2, pick(["m", "m", "k", "3"]));
    }

    write(2, "retornar c");

    if (chance(0.6)) {
        work(1, "k");
    }

    write(1, call);

    if (halves && chance(0.4)) {
        write(1, call);
    }

    return finish("R(k, m)", seed, [...(relayed ? relay : []), "", "F(n, m)", "    retornar R(n, m)"]);
}

/**
 * `F(n, m)` que llama a un auxiliar con toda clase de argumentos: el índice de un
 * ciclo, lo que le falta, un resto, constantes o dos veces lo mismo. Con ellos un
 * ciclo de `a` a `b` puede quedar vacío, o darse sólo en las primeras vueltas.
 *
 * @param {number} seed
 */
export function generateArgumentProgram(seed) {
    const { pick, chance, write, finish } = programWriter(seed, {});
    const range = () => pick([
        "1 hasta a", "a hasta 5", "a hasta b", "b hasta a", "1 hasta 5 - a",
        "1 hasta b", "a hasta 2 * a", "1 hasta a - b", "a bajahasta 1"
    ]);
    const loops = (depth, nested) => {
        write(depth, `para j${depth} = ${range()}`);

        if (nested) {
            loops(depth + 1, false);
        } else {
            write(depth + 1, "c = c + 1");
        }
    };
    const recursive = chance(0.3);
    const inLoop = chance(0.7);
    const values = inLoop
        ? ["i", "i", "i", "n - i", "2 * i", "i - 1", "Piso(i / 2)", "i % 5", "n", "m", "3", "m - i", "i + m", "n + 1"]
        : ["n", "m", "3", "0", "n - m", "n % 5", "2 * m", "Piso(n / 2)", "5 - n", "n + m", "Minimo(n, 4)", "Maximo(n, m)"];

    write(1, "c = 0");

    if (recursive) {
        write(1, "si k <= 1");
        write(2, "retornar c");
    }

    if (chance(0.3)) {
        write(1, `si ${pick(["a < 5", "a > 5", "b > 5", "a == 1", "a > b", "a % 2 == 0"])}`);
        loops(2, chance(0.4));
    } else {
        loops(1, chance(0.6));
    }

    if (chance(0.3)) {
        loops(1, false);
    }

    if (recursive) {
        write(1, "c = c + G(Piso(k / 2), a, b)");
    }

    const call = `G(${[
        ...(recursive ? [pick(["n", "m", inLoop ? "i" : "n"])] : []),
        pick(values), pick([...values, "m", "m", "n"])
    ].join(", ")})`;

    return finish(recursive ? "G(k, a, b)" : "G(a, b)", seed, ["", "F(n, m)", ...(inLoop
        ? [
            "    c = 0",
            `    para i = ${pick(["1 hasta n", "n bajahasta 1", "1 hasta m", "1 hasta 4"])}`,
            `        c = c + ${call}`,
            "    retornar c"
        ]
        : [`    retornar ${call}`])]);
}

/**
 * Escribe un programa a partir de una semilla.
 *
 * @param {number} seed
 * @param {Record<string, ReadonlyArray<string>>} helpers las funciones auxiliares que puede necesitar
 * @param {Record<string, string>} [dependencies] cuál necesita a otra
 */
export function programWriter(seed, helpers, dependencies = DEPENDENCIES) {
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
                    used.add(dependencies[name]).add(name);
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
