import { programWriter } from "./RandomCallPrograms.js";

/**
 * Programas al azar con las funciones que trabajan con varios elementos a la vez, y con recursiones que avanzan
 * por un bloque o por un vector. Ver `RandomMemoryPrograms.js`.
 */

const LIBRARIES = `incluir "clrs.lib.mem"
incluir "clrs.lib.std"
`;

// Cantidades -------------------------------------------------------------------------------------------------------

const SIZE_HELPERS = Object.freeze({
    LIMPIA: ["LIMPIA(b, k)", "    RellenarMemoria(b, 0, k)", "    retornar 0"],
    NUEVO: ["NUEVO(k)", "    retornar ReservarEnCero(Entero32, k)"],
    IGUALES: ["IGUALES(a, b, k)", "    si CompararMemoria(a, b, k) == 0", "        retornar 1", "    retornar 0"],
    CRECE: ["CRECE(b, k)", "    b = Redimensionar(b, k)", "    Liberar(b)", "    retornar 0"]
});

const SIZE_DRIVER = `
Marca()
    retornar 0

Probar(n, m, caso)
    p = ReservarEnCero(Entero32, n)
    q = ReservarEnCero(Entero32, m)
    si caso == 1
        RellenarMemoria(p, 5, n)
    si caso == 2
        RellenarMemoria(p, 1, n)
        RellenarMemoria(q, 1, m)
    Marca()
    c = F(p, q, n, m)
    Marca()
    retornar c
`;

/** `F(p, q, n, m)`: un bloque de `n` elementos y otro de `m`, cada uno con el mismo valor en todos. */
export function generateSizeProgram(seed) {
    const writer = programWriter(seed, SIZE_HELPERS);
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    /** Los índices de los ciclos que contienen a una instrucción: van de 1 a `n` o a `m`. */
    const turns = [];
    // Cantidades que caben en `p`, las que caben en los dos y las que son mayores que cero.
    const inFirst = () => pick(["n", "n", "Piso(n / 2)", "n - 1", "1", "0", ...turns.filter(({ limit }) => limit === "n").flatMap(({ name }) => [name, name, `n - ${name}`])]);
    const inBoth = () => pick(["Minimo(n, m)", "Minimo(n, m)", "Piso(Minimo(n, m) / 2)", "1", ...turns.map(({ name }) => `Minimo(${name}, Minimo(n, m))`)]);
    const positive = (...others) => pick(["n", "m", "n + m", "2 * n", "Maximo(n, m)", "5", "1", ...others, ...turns.flatMap(({ name }) => [name, name, `2 * ${name}`])]);
    const call = depth => pick([
        () => write(depth, `RellenarMemoria(p, 1, ${inFirst()})`),
        () => write(depth, `RellenarMemoria(q, 1, ${pick(["m", "Piso(m / 2)", "1"])})`),
        () => write(depth, `${pick(["CopiarMemoria(p, q", "CopiarMemoria(q, p", "MoverMemoria(p, q", "MoverMemoria(p, p"])}, ${inBoth()})`),
        () => write(depth, "MoverMemoria(p + 1, p, n - 1)"),
        () => write(depth, `c = c + IGUALES(p, q, ${inBoth()})`),
        () => {
            write(depth, `si BuscarEnMemoria(p, ${pick(["5", "0", "1"])}, ${inFirst()}) == NULO`);
            write(depth + 1, "c = c + 1");
        },
        () => write(depth, `${fresh("b")} = ${pick(["ReservarEnCero(Entero32, ", "NUEVO("])}${positive("n * m")})`),
        () => {
            const block = fresh("b");

            write(depth, `${block} = ReservarConPropiedad(Entero32, ${positive("n * m")})`);
            write(depth, `${fresh("d")} = Clonar(${block})`);
        },
        () => {
            const block = fresh("b");

            write(depth, `${block} = Reservar(Entero32, 4)`);

            if (chance(0.5)) {
                write(depth, `c = c + CRECE(${block}, ${positive()})`);
            } else {
                write(depth, `${block} = Redimensionar(${block}, ${positive()})`);
                write(depth, `Liberar(${block})`);
            }
        },
        () => write(depth, `c = c + LIMPIA(p, ${inFirst()})`)
    ])();
    const statement = (depth, budget) => {
        if (budget > 0 && chance(0.35)) {
            const [name, limit] = [fresh("i"), pick(["n", "n", "m"])];

            write(depth, `para ${name} = 1 hasta ${limit}`);
            turns.push({ name, limit });
            block(depth + 1, budget - 1);
            turns.pop();
        } else if (budget > 0 && chance(0.2)) {
            write(depth, `si ${pick(["n > m", "n > 5", "m % 2 == 0", "p[0] == 0"])}`);
            block(depth + 1, budget - 1);

            if (chance(0.4)) {
                write(depth, "sino");
                block(depth + 1, budget - 1);
            }
        } else {
            call(depth);
        }
    };
    const block = (depth, budget) => {
        for (let count = pick([1, 1, 2]); count > 0; count--) {
            statement(depth, budget);
        }
    };

    block(1, 2);

    const { source, ...program } = writer.finish("F(p, q, n, m)", seed);

    return { ...program, source: `${LIBRARIES}\n${source}\n${SIZE_DRIVER}` };
}

// Recursiones ------------------------------------------------------------------------------------------------------

const VECTOR = `Vector
    cantidad: Entero32
    datos: Puntero

G = Reservar(Vector)
`;

const LEVEL_HELPERS = Object.freeze({
    LLENA: ["LLENA(p, m, k)", "    para i = 0 hasta m - 1", "        p[i] = k", "    retornar 0"],
    REDUCE: ["REDUCE(w)", "    w.cantidad = w.cantidad - 1", "    retornar 0"],
    GASTA: ["GASTA(k)", "    c = 0", "    para i = 1 hasta k", "        c = c + 1", "    retornar c"]
});

const LEVEL_DRIVER = `
Marca()
    retornar 0

Probar(A[], x, caso)
    n = Longitud(A)
    d = Reservar(Entero32, n + 1)
    para i = 0 hasta n - 1
        d[i] = A[i]
        si caso == 1
            d[i] = x
    d[n] = 0
    v = Reservar(Vector)
    v.cantidad = n
    v.datos = d
    G.cantidad = n
    G.datos = d
    si caso == 2
        v = G
    Marca()
    c = F(v, d, n, x)
    Marca()
    retornar c
`;

/** `F(v, d, n, x)` llama a `R`, que avanza por el bloque `d` o por el vector `v`. */
export function generateLevelMemoryProgram(seed) {
    const writer = programWriter(seed, LEVEL_HELPERS);
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    const missing = pick(["x * 1 + 1", "x + 1", "0"]);
    const kind = pick(["bloque", "vector", "método"]);
    const search = (place, operator = pick(["==", "==", "!="])) => {
        write(1, `si ${place} ${operator} x`);
        write(2, "retornar c");
    };
    const work = size => {
        write(1, `para ${fresh("j")} = 1 hasta ${size}`);
        write(2, "c = c + 1");
    };
    let header;
    let first;

    write(1, "c = 0");

    if (kind === "bloque") {
        // Cada nivel recibe el resto del bloque o el mismo, con menos elementos.
        const [next, size, place] = pick([
            ["p + 1", "k - 1", "p[0]"], ["p + 1", "k - 1", "*p"], ["Direccion(p[1])", "k - 1", "p[0]"],
            ["p", "k - 1", "p[k - 1]"], ["p", "Piso(k / 2)", "p[0]"], ["p + Piso(k / 2)", "Piso(k / 2)", "p[0]"]
        ]);
        const call = `c = c + R(${next}, ${size}, x)`;

        header = "R(p, k, x)";
        first = "R(d, n, x)";
        write(1, size === "k - 1" ? "si k <= 0" : "si k <= 1");
        write(2, "retornar c");

        if (chance(0.35)) {
            write(1, `${place} = ${missing}`);
        }
        if (chance(0.6)) {
            search(place);
        }
        if (chance(0.3)) {
            work("k");
        }

        write(1, call);

        if (size !== "k - 1" && chance(0.5)) {
            write(1, call);
        }
        if (chance(0.2)) {
            write(1, `RellenarMemoria(p, ${missing}, k)`);
        }
    } else {
        const isMethod = kind === "método";
        const self = isMethod ? "este" : "w";
        // Se avanza por un índice, o el vector se queda con menos elementos.
        const isCounted = chance(0.6);
        const own = isCounted ? "i" : `${self}.cantidad - 1`;
        const call = isMethod ? `${self}.R(${isCounted ? "i + 1, " : ""}x)` : `R(${self}, ${isCounted ? "i + 1, " : ""}x)`;

        header = isMethod ? `Vector.R(${isCounted ? "i, " : ""}x)` : `R(w, ${isCounted ? "i, " : ""}x)`;
        first = isMethod ? `v.R(${isCounted ? "0, " : ""}x)` : `R(v, ${isCounted ? "0, " : ""}x)`;
        write(1, isCounted ? `si i >= ${self}.cantidad` : `si ${self}.cantidad <= 0`);
        write(2, "retornar c");

        if (chance(0.3)) {
            write(1, `${self}.datos[${own}] = ${missing}`);
        }
        if (chance(0.5)) {
            search(`${self}.datos[${own}]`);
        }
        if (chance(0.3)) {
            work(pick([`${self}.cantidad`, isCounted ? "i" : "3"]));
        }
        if (!isCounted || chance(0.2)) {
            write(1, pick([
                `${self}.cantidad = ${self}.cantidad - 1`, `${self}.cantidad = ${self}.cantidad - 1`,
                `c = c + REDUCE(${self})`, "G.cantidad = G.cantidad - 1"
            ]));
            // Sin esto, un vector que no es `G` no terminaría nunca.
            write(1, `si ${self}.cantidad > 200`);
            write(2, "retornar c");
        }

        write(1, `c = c + ${call}`);
    }

    write(1, "retornar c");
    write(0, "");
    write(0, "F(v, d, n, x)");
    write(1, "c = 0");

    if (chance(0.5)) {
        const name = pick(["d", "v.datos", "G.datos", "q"]);

        if (name === "q") {
            write(1, `q = ${pick(["d", "v.datos", "d + 0"])}`);
        }

        write(1, chance(0.5) ? `c = c + LLENA(${name}, n, ${missing})` : `${name}[0] = ${missing}`);
    }
    if (chance(0.2)) {
        write(1, pick(["v.cantidad = Piso(n / 2)", "G.cantidad = 1", "c = c + REDUCE(v)"]));
    }
    if (chance(0.25)) {
        write(1, `para ${fresh("i")} = 1 hasta n`);
        write(2, `c = c + ${first}`);
    } else {
        write(1, `c = c + ${first}`);
    }
    if (chance(0.3)) {
        write(1, `c = c + GASTA(${pick(["v.cantidad", "n", "G.cantidad"])})`);
    }

    // El encabezado es el de la función recursiva: `F` ya está escrita.
    const { source, ...program } = writer.finish(header, seed, []);

    return { ...program, source: `${LIBRARIES}${VECTOR}\n${source}\n${LEVEL_DRIVER}` };
}
