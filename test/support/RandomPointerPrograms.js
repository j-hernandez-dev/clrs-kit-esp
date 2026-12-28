import { programWriter } from "./RandomCallPrograms.js";

/**
 * Programas al azar con punteros: lo que hay en un bloque o en un campo se cambia por un camino y se usa por otro.
 * Lo que prepara cada uno está en `Probar`; ver `RandomMemoryPrograms.js`.
 */

const HEADER = `incluir "clrs.lib.mem"
incluir "clrs.lib.std"
Vector
    cantidad: Entero32
    datos: Puntero

G = Reservar(Vector)
`;

const HELPERS = Object.freeze({
    PONE: ["PONE(p, k)", "    *p = k", "    retornar 0"],
    LLENA: ["LLENA(p, m, k)", "    para i = 0 hasta m - 1", "        p[i] = k", "    retornar 0"],
    LLENAP: ["LLENAP(p, m, k)", "    para q = p hasta p + m - 1", "        *q = k", "    retornar 0"],
    LLENAV: ["LLENAV(w, m, k)", "    para i = 0 hasta m - 1", "        w.datos[i] = k", "    retornar 0"],
    LLENAD: ["LLENAD(w, m, k)", "    q = w.datos", "    para i = 0 hasta m - 1", "        q[i] = k", "    retornar 0"],
    LLENAG: ["LLENAG(m, k)", "    para i = 0 hasta m - 1", "        G.datos[i] = k", "    retornar 0"],
    GUARDA: ["GUARDA(w, p)", "    w.datos = p", "    retornar 0"],
    DATOS: ["DATOS(w)", "    retornar w.datos"],
    MISMO: ["MISMO(p)", "    retornar p"],
    ELIGE: ["ELIGE(s, t, k)", "    si k > 0", "        retornar s", "    retornar t"],
    CAMBIA: ["CAMBIA(w, k)", "    w.cantidad = k", "    retornar 0"],
    CAMBIAG: ["CAMBIAG(k)", "    G.cantidad = k", "    retornar 0"],
    INDIRECTO: ["INDIRECTO(w, k)", "    retornar CAMBIA(w, k)"],
    CUANTOS: ["CUANTOS(w)", "    retornar w.cantidad"],
    CUANTOSG: ["CUANTOSG()", "    retornar G.cantidad"],
    BUSCAV: [
        "BUSCAV(w, k)", "    para i = 0 hasta w.cantidad - 1", "        si w.datos[i] == k", "            retornar i", "    retornar -1"
    ]
});

const DRIVER = `
Marca()
    retornar 0

Probar(A[], x, caso)
    n = Longitud(A)
    d = Reservar(Entero32, n)
    e = Reservar(Entero32, n)
    para i = 0 hasta n - 1
        d[i] = A[i]
        e[i] = A[i]
        si caso == 2
            e[i] = x
        si caso == 3
            d[i] = x
    v = Reservar(Vector)
    v.cantidad = n
    v.datos = e
    si caso == 1
        v.datos = d
    G.cantidad = n
    G.datos = e
    si caso == 4
        v = G
    u = Reservar(Vector)
    u.cantidad = 1
    u.datos = e
    Marca()
    c = F(v, u, d, n, x)
    Marca()
    retornar c
`;

const FIELD = ".datos";
/** La estructura de `v.datos`, o null si el nombre es el del bloque. */
const structureOf = name => name.endsWith(FIELD) ? name.slice(0, -FIELD.length) : null;

/** `F(v, u, d, n, x)`: `d` y los `datos` de dos vectores, uno de ellos global. */
export function generatePointerProgram(seed) {
    const writer = programWriter(seed, HELPERS, { INDIRECTO: "CAMBIA" });
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    /** Con qué nombres se llega a cada bloque y a cada vector. El primero es el que tenía. */
    const blocks = [["d"], ["v.datos"], ["G.datos"]];
    const vectors = [["v"], ["G"]];
    const lastOf = names => chance(0.6) ? names.at(-1) : pick(names);
    // Lo que se busca, y otro valor que nunca es igual. `x + 1` también podría ser un puntero.
    const [wanted, other] = chance(0.2) ? ["3", "7"] : ["x", chance(0.8) ? "x * 1 + 1" : "x + 1"];
    const [operator, missing] = chance(0.75) ? ["==", other] : ["!=", wanted];
    const block = () => chance(0.5) ? blocks[0] : pick(blocks);

    const nameBlock = depth => {
        const names = block();
        const from = lastOf(names);
        const name = fresh("q");

        write(depth, `${name} = ${pick([
            from, `${from} + 0`, `${from} + 0`, `Direccion(${from}[0])`, `Direccion(${from}[0])`, `MISMO(${from})`,
            `BuscarEnMemoria(${from}, ${from}[0], n)`, structureOf(from) === null ? from : `DATOS(${structureOf(from)})`
        ])}`);
        names.push(name);
    };
    const nameVector = depth => {
        const names = pick(vectors);
        const name = fresh("w");

        write(depth, `${name} = ${lastOf(names)}`);
        names.push(name);
        blocks.find(([first]) => first === names[0] + FIELD)?.push(name + FIELD);
    };
    /** Un vector pasa a tener el bloque de otro. */
    const join = depth => {
        const names = pick(vectors);
        const from = blocks.findIndex(([first]) => first === names[0] + FIELD);
        const to = pick(blocks.keys().toArray().filter(index => index !== from));
        const [vector, block] = [lastOf(names), lastOf(blocks[to])];

        write(depth, chance(0.7) ? `${vector}${FIELD} = ${block}` : `c = c + GUARDA(${vector}, ${block})`);
        blocks[to].push(...names.map(name => name + FIELD));
        blocks.splice(from, 1);
    };
    /** Todo un bloque recibe un valor. */
    const fill = (depth, names) => {
        const name = lastOf(names);
        const owners = names.map(structureOf).filter(item => item !== null);
        const value = chance(0.85) ? missing : pick([wanted, other, "0"]);
        const index = fresh("i");
        // La función no recibe el bloque, sino un vector que lo tiene, o ni siquiera eso.
        const byOwner = () => write(depth, `c = c + ${owners.length === 0 ? `LLENA(${name}, n, ${value})`
            : owners.includes("G") && chance(0.6) ? `LLENAG(n, ${value})`
                : `${pick(["LLENAV", "LLENAD"])}(${pick(owners)}, n, ${value})`}`);

        pick([
            byOwner, byOwner,
            () => {
                write(depth, `para ${index} = 0 hasta n - 1`);
                write(depth + 1, `${name}[${index}] = ${value}`);
            },
            () => {
                write(depth, `para ${index} = ${name} hasta ${name} + n - 1`);
                write(depth + 1, chance(0.7) ? `*${index} = ${value}` : `c = c + PONE(${index}, ${value})`);
            },
            () => write(depth, `RellenarMemoria(${name}, ${value}, n)`),
            () => write(depth, `c = c + ${pick(["LLENA", "LLENAP"])}(${name}, n, ${value})`),
            () => {
                const copied = fresh("e");

                write(depth, `${copied} = Reservar(Entero32, n)`);
                write(depth, `RellenarMemoria(${copied}, ${value}, n)`);
                write(depth, `${pick(["CopiarMemoria", "MoverMemoria"])}(${name}, ${copied}, n)`);
            }
        ])();
    };
    const search = (depth, names) => {
        const name = chance(0.7) ? names[0] : pick(names);
        const vector = structureOf(name);
        const [turn, index] = [fresh("i"), fresh("i")];

        if (chance(0.75)) {
            write(depth, `para ${turn} = 1 hasta n`);
            write(depth + 1, `para ${index} = 0 hasta n - 1`);
            write(depth + 2, `si ${name}[${pick([index, index, "0"])}] ${operator} ${wanted}`);
            write(depth + 3, "retornar c");
        } else if (vector !== null) {
            write(depth, `c = c + BUSCAV(${vector}, ${wanted})`);
        } else {
            write(depth, `para ${index} = 0 hasta n - 1`);
            write(depth + 1, `si ${name}[${index}] ${operator} ${wanted}`);
            write(depth + 2, "retornar c");
        }
    };
    /** Lo que vale `cantidad` cambia por otro camino. */
    const change = depth => {
        const vector = lastOf(pick(vectors));
        const value = pick(["1", "1", "0", "n"]);
        const another = () => {
            const name = fresh("z");

            write(depth, `${name} = Reservar(Vector)`);
            write(depth, `${name}.cantidad = ${value}`);
            write(depth, `${name}.datos = d`);

            return name;
        };

        pick([
            () => write(depth, `${vector}.cantidad = ${value}`),
            () => write(depth, `${vector}.cantidad = ${value}`),
            () => write(depth, `c = c + ${pick([`CAMBIA(${vector}, ${value})`, `INDIRECTO(${vector}, ${value})`, `CAMBIAG(${value})`])}`),
            () => {
                const address = fresh("a");

                write(depth, `${address} = Direccion(${vector}.cantidad)`);
                write(depth, `${pick([`*${address}`, `${address}[0]`])} = ${value}`);
            },
            () => write(depth, `${pick(["CopiarMemoria", "MoverMemoria"])}(${vector}, ${chance(0.5) ? "u" : another()}, 1)`),
            () => write(depth, `v = ${chance(0.3) ? "u" : another()}`)
        ])();
    };
    /** Algo que se repite `cantidad` veces. */
    const count = depth => {
        const [turn, index] = [fresh("i"), fresh("i")];
        let vector = chance(0.6) ? "v" : pick(pick(vectors));

        if (chance(0.2)) {
            vector = fresh("w");
            write(depth, `${vector} = ${pick(["ELIGE(v, u, x)", "ELIGE(u, v, x)", "u"])}`);
        }

        const limit = pick([`${vector}.cantidad`, `${vector}.cantidad`, `CUANTOS(${vector})`, "CUANTOSG()"]);

        pick([
            () => {
                write(depth, `para ${turn} = 1 hasta ${limit}`);
                write(depth + 1, `para ${index} = 1 hasta n`);
                write(depth + 2, "c = c + 1");
            },
            () => {
                write(depth, `para ${turn} = 1 hasta n`);
                write(depth + 1, `para ${index} = 1 hasta ${limit}`);
                write(depth + 2, "c = c + 1");

                if (chance(0.4)) {
                    change(depth + 1);
                }
            },
            () => {
                write(depth, `${turn} = 0`);
                write(depth, `mientras ${turn} < ${vector}.cantidad`);

                if (chance(0.4)) {
                    change(depth + 1);
                }

                write(depth + 1, `${turn} = ${turn} + 1`);
            },
            () => {
                write(depth, `mientras ${vector}.cantidad > 0`);

                if (chance(0.4)) {
                    write(depth + 1, `para ${index} = 1 hasta n`);
                    write(depth + 2, "c = c + 1");
                }

                write(depth + 1, `${vector}.cantidad = ${vector}.cantidad - 1`);
            },
            // Un puntero que recorre estructuras: en cada vuelta lleva a otra.
            () => {
                write(depth, `para ${turn} = ${vector} hasta ${vector}`);
                write(depth + 1, `para ${index} = 1 hasta ${turn}.cantidad`);
                write(depth + 2, "c = c + 1");
            }
        ])();
    };

    if (chance(0.55)) {
        if (chance(0.4)) {
            join(1);
        }
        for (let names = pick([0, 1, 1, 2, 2]); names > 0; names--) {
            pick([nameBlock, nameBlock, nameVector])(1);
        }

        const names = block();

        fill(1, names);

        if (chance(0.2)) {
            nameBlock(1);
        }

        search(1, chance(0.85) ? names : pick(blocks));
    } else {
        const kept = chance(0.25) ? fresh("k") : null;

        if (kept !== null) {
            write(1, `${kept} = v.cantidad`);
        }
        if (chance(0.6)) {
            nameVector(1);
        }
        if (chance(0.8)) {
            change(1);
        }

        count(1);

        if (kept !== null) {
            write(1, `para ${fresh("i")} = 1 hasta ${kept}`);
            write(2, "c = c + 1");
        }
    }

    const { source, ...program } = writer.finish("F(v, u, d, n, x)", seed);

    return { ...program, source: `${HEADER}\n${source}\n${DRIVER}` };
}

// Bloques recién reservados ----------------------------------------------------------------------------------------

const NEW_HELPERS = Object.freeze({
    NUEVO: ["NUEVO(k)", "    r = Reservar(Vector)", "    r.cantidad = k", "    r.datos = NULO", "    retornar r"],
    COPIA: ["COPIA(w)", "    r = Reservar(Vector)", "    r.cantidad = w.cantidad", "    r.datos = w.datos", "    retornar r"],
    CAMBIA: ["CAMBIA(w, k)", "    w.cantidad = k", "    retornar 0"],
    // Parecen cambiar sólo un bloque nuevo, y no es así.
    QUIZA: ["QUIZA(w, k, x)", "    r = Reservar(Vector)", "    si x > 0", "        r = w", "    r.cantidad = k", "    retornar 0"],
    AMBOS: ["AMBOS(w, k)", "    r = Reservar(Vector)", "    r.cantidad = k", "    w.cantidad = k", "    retornar 0"],
    GUARDA: ["GUARDA(w, k)", "    r = Reservar(Vector)", "    w.datos = r", "    r.cantidad = k", "    r.datos = NULO", "    retornar r"],
    BAJA: [
        "BAJA(w, k)", "    si w.cantidad <= 0 o k <= 0", "        retornar 0", "    r = Reservar(Vector)", "    r.cantidad = w.cantidad - 1", "    r.datos = NULO",
        "    retornar 1 + BAJA(r, k - 1)"
    ]
});

/** `F(v, u, d, n, x)`: el campo de un vector se cambia con un nombre que quizá lleva a otro que se acaba de reservar. */
export function generateNewBlockProgram(seed) {
    const writer = programWriter(seed, NEW_HELPERS);
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    const vectors = ["v", "u"];
    const value = () => pick(["1", "1", "0", "n", `${pick(vectors)}.cantidad`]);
    const newest = () => chance(0.5) ? vectors.at(-1) : pick(vectors);
    const add = (depth, text) => {
        const name = fresh("w");

        write(depth, `${name} = ${text}`);
        vectors.push(name);

        return name;
    };
    const step = depth => pick([
        () => {
            const amount = chance(0.5) ? "n" : value();
            const name = add(depth, "Reservar(Vector)");

            write(depth, `${name}.cantidad = ${amount}`);
            write(depth, `${name}.datos = NULO`);

            if (chance(0.35)) {
                write(depth, `si ${pick(["x > 0", "n > 5"])}`);
                write(depth + 1, `${name} = ${pick(vectors)}`);
            }
        },
        () => add(depth, pick([`NUEVO(${value()})`, `COPIA(${pick(vectors)})`, pick(vectors), pick(vectors)])),
        () => write(depth, `${newest()}.cantidad = ${value()}`),
        () => write(depth, `${newest()}.cantidad = ${value()}`),
        () => write(depth, `c = c + ${pick([
            `CAMBIA(${newest()}, ${value()})`, `QUIZA(${newest()}, ${value()}, x)`, `AMBOS(${newest()}, ${value()})`
        ])}`),
        () => add(depth, `GUARDA(${newest()}, ${value()})`),
        () => {
            // Los dos llevan al mismo, y al final vale lo último que se escribió.
            const name = add(depth, "Reservar(Vector)");
            const [first, second] = chance(0.5) ? [name, add(depth, name)] : [add(depth, name), name];

            write(depth, `${name}.datos = NULO`);
            write(depth, `${first}.cantidad = ${pick(["1", "n"])}`);
            write(depth, `${second}.cantidad = ${pick(["1", "n"])}`);
        },
        () => {
            // Se llega también a través de otro.
            const outer = newest();
            const inner = add(depth, "Reservar(Vector)");

            write(depth, `${inner}.cantidad = n`);
            write(depth, `${inner}.datos = NULO`);
            write(depth, `${outer}.datos = ${inner}`);

            if (chance(0.4)) {
                write(depth, `${outer}.datos.cantidad = ${pick(["1", "n"])}`);
            }

            write(depth, `${pick([inner, inner, `${outer}.datos`])}.cantidad = ${pick(["1", "n", value()])}`);
            vectors.push(`${outer}.datos`);
        },
        () => {
            const [items, index] = [fresh("B"), fresh("i")];

            write(depth, `${items} = [${newest()}, ${pick(vectors)}]`);
            write(depth, `para ${index} = 0 hasta 1`);
            write(depth + 1, `${items}[${index}].cantidad = ${value()}`);
        },
        () => {
            const [turn, name] = [fresh("i"), fresh("t")];

            write(depth, `para ${turn} = 1 hasta 3`);
            write(depth + 1, `${name} = Reservar(Vector)`);
            write(depth + 1, `${name}.cantidad = ${turn}`);
            write(depth + 1, `${name}.datos = NULO`);
        }
    ])();
    const count = depth => {
        const [turn, index, name] = [fresh("i"), fresh("i"), chance(0.5) ? pick(["v", "v", "u"]) : newest()];

        pick([
            () => {
                write(depth, `para ${turn} = 1 hasta ${name}.cantidad`);
                write(depth + 1, `para ${index} = 1 hasta n`);
                write(depth + 2, "c = c + 1");
            },
            () => {
                write(depth, `para ${turn} = 1 hasta n`);
                write(depth + 1, `para ${index} = 1 hasta ${name}.cantidad`);
                write(depth + 2, "c = c + 1");

                if (chance(0.5)) {
                    const inner = vectors.length;

                    step(depth + 1);
                    vectors.length = inner;
                }
            },
            () => write(depth, `c = c + BAJA(${name}, n)`)
        ])();
    };

    for (let steps = pick([1, 1, 2, 2, 3]); steps > 0; steps--) {
        step(1);
    }

    count(1);

    if (chance(0.3)) {
        step(1);
        count(1);
    }

    const { source, ...program } = writer.finish("F(v, u, d, n, x)", seed);

    return { ...program, source: `${HEADER}\n${source}\n${DRIVER}` };
}
