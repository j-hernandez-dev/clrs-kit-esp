import { programWriter } from "./RandomCallPrograms.js";

/**
 * Programas al azar con bloques que tienen dueño: al liberar uno se liberan todos los que posee. Lo que parece un
 * paso puede ser una lista entera, y al revés. Ver `RandomMemoryPrograms.js`.
 */

const HEADER = `incluir "clrs.lib.mem"
Nodo
    clave: Entero32
    siguiente: Puntero
Lista
    cabeza: Puntero
`;

const HELPERS = Object.freeze({
    Insertar: [
        "Insertar(A, c)", "    x = ReservarConPropiedad(Nodo)", "    x.clave = c", "    x.siguiente = Transferir(A.cabeza)",
        "    A.cabeza = Transferir(x)", "    retornar 1"
    ],
    Quitar: [
        "Quitar(A)", "    si A.cabeza == NULO", "        retornar 0", "    v = Transferir(A.cabeza)",
        "    A.cabeza = Transferir(v.siguiente)", "    retornar v.clave"
    ],
    Sacar: ["Sacar(A)", "    v = Transferir(A.cabeza)", "    si v != NULO", "        A.cabeza = Transferir(v.siguiente)", "    retornar v"],
    Vaciar: ["Vaciar(A)", "    A.cabeza = NULO", "    retornar 0"],
    Consumir: ["Consumir(z)", "    retornar 0"],
    Tragar: ["Tragar(z)", "    escribir z == NULO"],
    Pasar: ["Pasar(A, B)", "    B.cabeza = Transferir(A.cabeza)", "    retornar 0"],
    Entregar: ["Entregar(A)", "    retornar Transferir(A.cabeza)"],
    Envolver: ["Envolver(z)", "    M = ReservarConPropiedad(Lista)", "    M.cabeza = Transferir(z)", "    retornar M"],
    Cadena: [
        "Cadena(m)", "    M = ReservarConPropiedad(Lista)", "    M.cabeza = NULO", "    para i = 1 hasta m",
        "        Insertar(PrestarMutable(M), i)", "    retornar Transferir(M.cabeza)"
    ],
    Colgar: ["Colgar(z, A)", "    si z.siguiente == NULO", "        z.siguiente = Transferir(A.cabeza)", "    retornar 0"],
    Soltar: ["Soltar(z)", "    z.siguiente = NULO", "    retornar 0"],
    Suelto: ["Suelto(c)", "    x = ReservarConPropiedad(Nodo)", "    x.clave = c", "    x.siguiente = NULO", "    retornar x"]
});

/** `F(L, n, k)`: una lista prestada de `n` nodos. En algunos recibe además la propiedad de otra. */
export function generateOwnerProgram(seed) {
    const writer = programWriter(seed, HELPERS, { Cadena: "Insertar" });
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    const isShared = chance(0.35);
    const isGrouped = chance(0.1);
    const receivesChain = chance(0.15);
    /** Con qué se llega a una lista. De las propias se es dueño. */
    const lists = ["L"];
    const own = [];
    /** Variables dueñas de una cadena de nodos, o que valen NULO. */
    const chains = receivesChain ? ["w"] : [];
    const lent = list => list === "L" ? list : `PrestarMutable(${list})`;
    const list = () => pick(lists);
    const newChain = (depth, value) => {
        const name = fresh("v");

        write(depth, `${name} = ${value}`);
        chains.push(name);

        // De una variable que siempre vale NULO no se pueden pedir campos.
        if (value === "NULO") {
            write(depth, "si k > 5");
            write(depth + 1, `${name} = Suelto(1)`);
        }

        return name;
    };
    const newList = (depth, value) => {
        const name = fresh("M");

        write(depth, `${name} = Envolver(${value})`);
        lists.push(name);
        own.push(name);

        return name;
    };
    const chain = depth => chains.length > 0 ? pick(chains) : newChain(depth, pick(["Suelto(c)", "NULO", "Cadena(2)", "Cadena(n)"]));
    const some = () => pick(["NULO", "Suelto(c)", "Suelto(c)", "Cadena(2)", "Cadena(n)"]);
    const condition = () => pick(["k == 0", "k == 1", "k > 0"]);
    /** Las variables que se crean dentro terminan ahí, y con ellas lo que tienen. */
    const inside = (depth, body) => {
        const sizes = [lists, own, chains].map(items => items.length);

        body(depth);
        [lists, own, chains].forEach((items, index) => { items.length = sizes[index]; });
    };

    // Lo que se suele escribir: sacar un nodo y volver a enlazar el resto.
    const usual = depth => pick([
        () => {
            const [from, name] = [list(), fresh("v")];

            write(depth, `si ${from}.cabeza != NULO`);
            write(depth + 1, `${name} = Transferir(${from}.cabeza)`);
            write(depth + 1, `${from}.cabeza = Transferir(${name}.siguiente)`);
            write(depth + 1, `c = c + ${name}.clave`);
        },
        () => {
            const [to, name] = [list(), fresh("v")];

            write(depth, `${name} = Suelto(c)`);
            write(depth, `${name}.siguiente = Transferir(${to}.cabeza)`);
            write(depth, `${to}.cabeza = Transferir(${name})`);
        },
        () => write(depth, `c = c + ${chance(0.5) ? `Quitar(${lent(list())})` : `Insertar(${lent(list())}, c)`}`),
        () => newChain(depth, `Sacar(${lent(list())})`),
        () => newChain(depth, pick(["Cadena(n)", "Cadena(3)"])),
        () => newList(depth, some()),
        () => write(depth, own.length > 0 ? `${pick(own)}.cabeza = ${some()}` : "c = c + 1"),
        () => {
            const name = chain(depth);

            write(depth, `si ${name} != NULO`);
            write(depth + 1, `${name}.siguiente = ${some()}`);
        }
    ])();
    // Cada una es un camino por el que lo que se libera, o se copia, no es lo que parece.
    const misleading = depth => pick([
        () => {
            const [name, loan] = [newChain(depth, pick(["Suelto(c)", `Sacar(${lent(list())})`])), fresh("p")];

            write(depth, `si ${name} != NULO`);
            write(depth + 1, `${loan} = PrestarMutable(${name})`);
            write(depth + 1, `${loan}.siguiente = Transferir(L.cabeza)`);
        },
        () => {
            const name = newChain(depth, pick(["Suelto(c)", "Sacar(L)"]));

            write(depth, `si ${name} != NULO`);
            write(depth + 1, `c = c + ${pick([`Colgar(PrestarMutable(${name}), L)`, `Soltar(PrestarMutable(${name}))`])}`);
        },
        () => write(depth, `c = c + Pasar(L, ${lent(newList(depth, pick(["NULO", "Cadena(2)"])))})`),
        () => {
            const name = newList(depth, "NULO");

            write(depth, `${name}.cabeza = Transferir(L.cabeza)`);
            write(depth, pick([`${name}.cabeza = NULO`, "c = c + 1"]));
        },
        () => {
            const name = newChain(depth, "Transferir(L.cabeza)");

            write(depth, `si ${condition()} y ${name} != NULO`);
            write(depth + 1, `L.cabeza = Transferir(${name}.siguiente)`);
        },
        () => {
            const name = newChain(depth, "ReservarConPropiedad(Nodo)");

            write(depth, `${name}.clave = c`);
            write(depth, `${name}.siguiente = ${pick(["Cadena(n)", "Cadena(n)", "NULO", "Transferir(L.cabeza)"])}`);
            write(depth, `para ${fresh("i")} = 1 hasta n`);
            write(depth + 1, `${fresh("w")} = Clonar(${name})`);
        },
        () => {
            write(depth, `Liberar(${newChain(depth, pick(["Transferir(L.cabeza)", "Sacar(L)"]))})`);
            chains.pop();
        },
        // Nadie guarda lo que se saca.
        () => write(depth, pick(["Entregar(L)", "Sacar(L)", "escribir Entregar(L) == NULO", "Tragar(Transferir(L.cabeza))", "Tragar(Sacar(L))"])),
        () => {
            write(depth, `si ${condition()}`);
            inside(depth + 1, inner => newChain(inner, pick(["Transferir(L.cabeza)", "Entregar(L)", "Sacar(L)"])));
        },
        () => {
            const [name, other, moved] = [newChain(depth, "Suelto(c)"), fresh("o"), fresh("z")];

            // El bloque cambia de variable, y con otra se llega al mismo.
            write(depth, `${other} = ${isShared ? pick(["Compartir", "ReferenciaDebil"]) : "PrestarMutable"}(${name})`);
            write(depth, isShared ? `${moved} = Transferir(${name})` : "c = c + 1");
            write(depth, `${other}.siguiente = ${pick(["Transferir(L.cabeza)", "NULO"])}`);
            write(depth, isShared ? pick([`${moved}.siguiente = NULO`, "c = c + 1"]) : `FinalizarPrestamo(${other})`);
            chains.splice(chains.indexOf(name), isShared ? 1 : 0);
        }
    ])();
    const sharing = depth => pick([
        () => newChain(depth, `Compartir(${pick([chain(depth), `${list()}.cabeza`])})`),
        () => write(depth, `${list()}.cabeza = Compartir(${chain(depth)})`),
        () => {
            const [first, second] = [chain(depth), chain(depth)];

            if (first === second) {
                return write(depth, "c = c + 1");
            }

            write(depth, `si ${first} != NULO y ${second} != NULO`);
            write(depth + 1, `si ${first}.siguiente == NULO y ${second}.siguiente == NULO y ${first} != ${second}`);
            write(depth + 2, `${first}.siguiente = Compartir(${second})`);
        },
        () => {
            const [name, weak] = [chain(depth), fresh("d")];

            write(depth, `${weak} = ReferenciaDebil(${name})`);
            write(depth, `si EstaVigente(${weak})`);
            write(depth + 1, `c = c + ${weak}.clave`);
        }
    ])();
    const other = (depth, budget) => pick([
        () => write(depth, `c = c + Vaciar(${lent(list())})`),
        () => write(depth, `${list()}.cabeza = ${some()}`),
        () => newChain(depth, pick([`Transferir(${list()}.cabeza)`, `Entregar(${lent(list())})`])),
        () => {
            const name = chain(depth);

            write(depth, `si ${name} != NULO`);
            write(depth + 1, `${list()}.cabeza = Transferir(${name}.siguiente)`);
            write(depth + 1, `${name}.clave = c`);
        },
        () => {
            const name = chain(depth);

            write(depth, `si ${name} != NULO`);
            write(depth + 1, `${name}.siguiente = Transferir(${list()}.cabeza)`);
        },
        () => {
            const name = chain(depth);

            write(depth, `${list()}.cabeza = Transferir(${name})`);
            write(depth, `${name} = ${some()}`);
        },
        () => {
            const name = chain(depth);

            write(depth, `c = c + Consumir(Transferir(${name}))`);
            write(depth, `${name} = ${some()}`);
        },
        () => write(depth, `${chain(depth)} = ${pick([some(), `Transferir(${list()}.cabeza)`, `Sacar(${lent(list())})`])}`),
        () => newList(depth, `Transferir(${list()}.cabeza)`),
        () => {
            const [from, to] = [list(), list()];

            write(depth, from === to ? "c = c + 1" : `c = c + Pasar(${lent(from)}, ${lent(to)})`);
        },
        () => newChain(depth, `Clonar(${pick([...chains, `${list()}.cabeza`])})`),
        () => {
            const name = chain(depth);

            write(depth, `Liberar(${name})`);
            write(depth, `${name} = NULO`);
        },
        () => nested(depth, budget), () => nested(depth, budget),
        () => {
            const name = chain(depth);

            write(depth, `si ${name} == NULO`);
            write(depth + 1, `${name} = ${pick(["Suelto(1)", `Transferir(${list()}.cabeza)`])}`);
        }
    ])();
    const nested = (depth, budget) => {
        if (budget === 0) {
            return write(depth, "c = c + 1");
        }

        const isLoop = chance(0.4);

        write(depth, isLoop ? `para ${fresh("i")} = 1 hasta ${pick(["n", "3"])}` : `si ${condition()}`);
        inside(depth + 1, inner => block(inner, budget - 1));

        if (!isLoop && chance(0.4)) {
            write(depth, "sino");
            inside(depth + 1, inner => block(inner, budget - 1));
        }
        if (isLoop && chance(0.3)) {
            write(depth + 1, `si ${condition()}`);
            write(depth + 2, "retornar c");
        }
    };
    const statement = (depth, budget) => {
        const kind = writer.random();

        if (isShared && kind < 0.3) {
            sharing(depth);
        } else if (kind < 0.7) {
            usual(depth);
        } else {
            other(depth, budget);
        }
    };
    const block = (depth, budget) => {
        write(depth, "c = c + 1");

        for (let count = pick([1, 2]); count > 0; count--) {
            statement(depth, budget);
        }
    };

    if (chance(0.65)) {
        if (chance(0.4)) {
            usual(1);
        }
        misleading(1);
        if (chance(0.4)) {
            usual(1);
        }
    } else {
        for (let count = pick([1, 2, 3, 4]); count > 0; count--) {
            statement(1, 1);
        }
    }

    if (chance(0.15) && chains.length > 0) {
        write(1, `c = c + Consumir(Transferir(${pick(chains)}))`);
    }

    // `Probar` también los usa.
    writer.use("Cadena(");

    const { source, ...program } = writer.finish(`F(L, ${receivesChain ? "w, " : ""}n, k)`, seed);
    const complete = `${HEADER}\n${source}\n${driver({ receivesChain, isGrouped })}`;

    return { ...program, source: isShared ? complete.replaceAll("ReservarConPropiedad", "ReservarCompartido") : complete };
}

/** `isGrouped`: el primer nodo está en un bloque de dos, y el segundo tiene otra lista. */
const driver = ({ receivesChain, isGrouped }) => `
Marca()
    retornar 0

Probar(n, k)
    L = ReservarConPropiedad(Lista)
    L.cabeza = Cadena(n)
${receivesChain ? "    w = Cadena(n)\n" : ""}${isGrouped ? `    g = ReservarConPropiedad(Nodo, 2)
    g[0].clave = 1
    g[1].clave = 2
    g[0].siguiente = Transferir(L.cabeza)
    g[1].siguiente = Cadena(n)
    L.cabeza = Transferir(g)
` : ""}    Marca()
    c = F(PrestarMutable(L), ${receivesChain ? "Transferir(w), " : ""}n, k)
    Marca()
    retornar c
`;
