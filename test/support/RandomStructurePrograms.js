import { programWriter } from "./RandomCallPrograms.js";

/**
 * Programas al azar con estructuras. En unos, un puntero puede llevar a varias, cada una con sus métodos; en otros
 * cambia a cuál lleva cada posición de un bloque o de un arreglo. Ver `RandomMemoryPrograms.js`.
 */

const LIBRARIES = `incluir "clrs.lib.mem"
incluir "clrs.lib.std"
`;

// Métodos ----------------------------------------------------------------------------------------------------------

/** Tres estructuras con los mismos métodos, que no cuestan lo mismo. */
const METHODS = `Caja
    cantidad: Entero32
    datos: Puntero
Registro
    edad: Entero32
    otra: Entero32
Par
    a: Puntero
    b: Puntero

Caja.Buscar(k)
    para i = 0 hasta este.cantidad - 1
        si este.datos[i] == k
            retornar i
    retornar -1

Caja.Trabajar(m)
    c = 0
    para i = 1 hasta este.cantidad
        c = c + 1
    retornar c

Caja.Llenar(k)
    para i = 0 hasta este.cantidad - 1
        este.datos[i] = k
    retornar 0

Caja.Cuantos()
    retornar este.cantidad

Caja.Reducir()
    si este.cantidad > 0
        este.cantidad = este.cantidad - 1
    retornar 0

Par.Buscar(k)
    retornar este.a.Buscar(k)

Par.Trabajar(m)
    c = 0
    para i = 1 hasta m
        para j = 1 hasta m
            c = c + 1
    retornar c

Par.Llenar(k)
    retornar este.b.Llenar(k)

Par.Cuantos()
    retornar 1

Registro.Buscar(k)
    si este.edad == k
        retornar 1
    retornar 0

Registro.Trabajar(m)
    retornar este.edad

Registro.Llenar(k)
    este.edad = k
    retornar 0

Registro.Cuantos()
    retornar este.otra
`;

const METHOD_HELPERS = Object.freeze({
    BUSCAR: ["BUSCAR(s, m, k)", "    para i = 0 hasta m - 1", "        si s[i].edad == k", "            retornar i", "    retornar -1"],
    PONER: ["PONER(s, k)", "    s.edad = k", "    retornar 0"],
    TODOS: ["TODOS(s, m, k)", "    para i = 0 hasta m - 1", "        s[i].edad = k", "    retornar 0"],
    CUAL: ["CUAL(s, t, k)", "    si k > 0", "        retornar s", "    retornar t"],
    LLAMAR: ["LLAMAR(s, m)", "    retornar s.Trabajar(m)"]
});

const METHOD_DRIVER = `
Marca()
    retornar 0

NuevaCaja(A[], n, x, igual)
    w = Reservar(Caja)
    w.cantidad = n
    w.datos = Reservar(Entero32, n)
    para i = 0 hasta n - 1
        w.datos[i] = A[i]
        si igual
            w.datos[i] = x
    retornar w

Probar(A[], x, caso)
    n = Longitud(A)
    r = Reservar(Registro, n)
    para i = 0 hasta n - 1
        r[i].edad = A[i]
        r[i].otra = A[i]
        si caso == 3
            r[i].edad = x
    v = NuevaCaja(A, n, x, caso == 1 o caso == 4)
    p = Reservar(Par)
    p.a = NuevaCaja(A, n, x, caso == 2 o caso == 4)
    p.b = NuevaCaja(A, n, x, FALSO)
    si caso == 5
        p.a = v
        p.b = v
    Marca()
    c = F(v, r, p, n, x)
    Marca()
    retornar c
`;

/** `F(v, r, p, n, x)`: una caja, un bloque de registros y un par de cajas. */
export function generateMethodProgram(seed) {
    const writer = programWriter(seed, METHOD_HELPERS);
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    /** Con qué se llega a una caja, al bloque de registros, a uno solo y a cualquiera. */
    const boxes = ["v", "p.a", "p.b"];
    const groups = ["r"];
    const singles = [];
    const pointers = ["v", "p", "r", "p.a"];
    const value = () => pick(["x", "x + 1", "x * 1 + 1", "0", `${pick(groups)}[0].edad`]);
    const one = () => pick(singles.length > 0 ? singles : [`Direccion(${pick(groups)}[0])`]);
    const newPointer = (depth, text, ...lists) => {
        const name = fresh("q");

        write(depth, `${name} = ${text}`);
        [pointers, ...lists].forEach(items => items.push(name));

        return name;
    };

    const maybeOther = (depth, name) => {
        write(depth, `si ${pick(["x > 0", "n > 0", "n < 0", `${pick(groups)}[0].edad == x`])}`);
        write(depth + 1, `${name} = ${pick(pointers)}`);
    };
    // De cada una sale un puntero que quizá lleva a otra estructura.
    const mix = depth => pick([
        () => maybeOther(depth, newPointer(depth, pick(pointers))),
        () => newPointer(depth, `CUAL(${pick(pointers)}, ${pick(pointers)}, x)`),
        () => {
            const items = fresh("t");

            write(depth, `${items} = [${pick(pointers)}, ${pick(pointers)}]`);
            newPointer(depth, `${items}[${pick(["0", "1"])}]`);
        },
        // Una copia no dice qué contiene, aunque después pueda recibir algo que sí se sabe.
        () => {
            const items = fresh("t");

            write(depth, `${items} = Copiar([${pick(pointers)}, ${pick(pointers)}])`);
            maybeOther(depth, newPointer(depth, `${items}[${pick(["0", "1"])}]`));
        },
        () => {
            const items = fresh("t");

            write(depth, `${items} = []`);
            write(depth, `Agregar(${items}, ${pick(pointers)})`);
            write(depth, `Insertar(${items}, 0, ${pick(pointers)})`);
            newPointer(depth, `${items}[${pick(["0", "1"])}]`);
        },
        () => {
            const items = fresh("t");

            write(depth, `${items} = Reservar(Puntero, 2)`);
            write(depth, chance(0.6) ? `RellenarMemoria(${items}, ${pick(pointers)}, 2)` : `${items}[0] = ${pick(pointers)}`);
            newPointer(depth, `${items}[0]`);
        }
    ])();
    const change = depth => pick([
        () => write(depth, `${pick(groups)}[${pick(["0", "n - 1"])}].edad = ${value()}`),
        () => {
            const index = fresh("i");

            write(depth, `para ${index} = 0 hasta n - 1`);
            write(depth + 1, `${pick(groups)}[${index}].${pick(["edad", "edad", "otra"])} = ${value()}`);
        },
        () => newPointer(depth, `Direccion(${pick(groups)}[${pick(["0", "1"])}])`, singles),
        () => newPointer(depth, pick(groups), groups),
        () => write(depth, `${pick(singles.length > 0 ? singles : [`${pick(groups)}[0]`])}.edad = ${value()}`),
        () => write(depth, `c = c + PONER(${one()}, ${value()})`),
        () => write(depth, `c = c + TODOS(${pick(groups)}, n, ${value()})`),
        () => newPointer(depth, pick([pick(boxes), pick(boxes), `CUAL(${pick(boxes)}, p.a, x)`]), boxes),
        () => write(depth, `${pick(boxes)}.cantidad = ${pick(["n", "1", "0", `Piso(${pick(boxes)}.cantidad / 2)`])}`),
        () => write(depth, `${pick(boxes)}.Reducir()`),
        () => write(depth, `${pick(pointers)}.Llenar(${value()})`),
        () => write(depth, `p.${pick(["a", "b"])} = ${pick(boxes)}`),
        () => write(depth, `${pick(boxes)}.datos[0] = ${value()}`)
    ])();
    const use = depth => pick([
        () => {
            const index = fresh("i");

            write(depth, `para ${index} = 0 hasta n - 1`);
            write(depth + 1, `si ${pick(groups)}[${pick([index, index, "0"])}].${pick(["edad", "edad", "otra"])} ${pick(["==", "!=", ">"])} x`);
            write(depth + 2, "retornar c");
        },
        () => {
            const [turn, index] = [fresh("i"), fresh("i")];

            write(depth, `para ${turn} = 1 hasta ${pick(["n", `${pick(boxes)}.cantidad`])}`);
            write(depth + 1, `para ${index} = 0 hasta n - 1`);
            write(depth + 2, `si ${pick(groups)}[${index}].edad ${pick(["==", "!="])} x`);
            write(depth + 3, "retornar c");
        },
        () => write(depth, `c = c + BUSCAR(${pick(groups)}, n, x)`),
        () => write(depth, `c = c + ${pointers.at(-1)}.Buscar(x)`),
        () => write(depth, `c = c + ${pointers.at(-1)}.Trabajar(n)`),
        () => write(depth, `c = c + ${pick([`${pick(pointers)}.Trabajar(n)`, `LLAMAR(${pick(pointers)}, n)`])}`),
        () => {
            const index = fresh("i");

            write(depth, `para ${index} = 1 hasta ${pick(["n", "3", `${pick(boxes)}.Cuantos()`, `${pick(pointers)}.Cuantos()`])}`);
            write(depth + 1, `c = c + ${pick([
                "1", `${pick(pointers)}.Buscar(${index})`, `${pick(pointers)}.Trabajar(${pick(["n", index, "2"])})`
            ])}`);
        },
        () => {
            const box = pick(boxes);

            write(depth, `mientras ${box}.cantidad > 0`);
            write(depth + 1, `c = c + ${pick(["1", `${pick(pointers)}.Buscar(x)`])}`);
            write(depth + 1, `${box}.cantidad = ${box}.cantidad - 1`);
        }
    ])();

    for (let count = pick([0, 1, 1, 2]); count > 0; count--) {
        change(1);
    }
    for (let count = pick([0, 1, 1, 2]); count > 0; count--) {
        mix(1);
    }

    use(1);

    if (chance(0.4)) {
        change(1);
        use(1);
    }

    const { source, ...program } = writer.finish("F(v, r, p, n, x)", seed);

    return { ...program, source: `${LIBRARIES}${METHODS}\n${source}\n${METHOD_DRIVER}` };
}

// Posiciones -------------------------------------------------------------------------------------------------------

const TABLES = `Registro
    edad: Entero32
    otra: Entero32
Tabla
    cantidad: Entero32
    datos: Puntero
`;

const POSITION_HELPERS = Object.freeze({
    PONE: ["PONE(P, k, m)", "    para i = 0 hasta m - 1", "        P[i] = k", "    retornar 0"],
    PONEA: ["PONEA(P[], k, m)", "    para i = 0 hasta m - 1", "        P[i] = k", "    retornar 0"],
    PONET: ["PONET(t, k, m)", "    para i = 0 hasta m - 1", "        t.datos[i] = k", "    retornar 0"],
    METE: ["METE(P[], k)", "    Insertar(P, 0, k)", "    retornar 0"],
    EDADES: ["EDADES(P, k, m)", "    para i = 0 hasta m - 1", "        P[i].edad = k", "    retornar 0"],
    INDIRECTO: ["INDIRECTO(P, k, m)", "    retornar PONE(P, k, m)"],
    CAMBIA: ["CAMBIA(t, D, k)", "    t.datos = D", "    t.cantidad = k", "    retornar 0"],
    BUSCAR: ["BUSCAR(P, k, m)", "    para i = 0 hasta m - 1", "        si P[i].edad == k", "            retornar i", "    retornar -1"],
    GASTA: ["GASTA(t, m)", "    k = 0", "    para i = 1 hasta Minimo(t.edad, m)", "        k = k + 1", "    retornar k"],
    HAY: ["HAY(t, k)", "    si t.edad == k", "        retornar 1", "    retornar 0"],
    MISMO: ["MISMO(P)", "    retornar P"]
});

const POSITION_DRIVER = `
Marca()
    retornar 0

Nuevo(k)
    t = Reservar(Registro)
    t.edad = k
    t.otra = k
    retornar t

Probar(V[], x, caso)
    n = Longitud(V)
    M = Reservar(Puntero, n)
    s = Reservar(Tabla)
    s.cantidad = n
    s.datos = Reservar(Puntero, n)
    A = []
    para i = 0 hasta n - 1
        M[i] = Nuevo(V[i])
        s.datos[i] = Nuevo(V[i])
        A[i] = Nuevo(V[i])
        si caso == 2
            M[i].edad = x
            s.datos[i].edad = x
            A[i].edad = x
    w = Nuevo(x + 1)
    si caso == 1
        w.edad = x
    si caso == 3
        w = M[0]
        s.datos = M
        A[0] = w
    Marca()
    c = F(M, A, s, w, n, x)
    Marca()
    retornar c
`;

const FIELD = ".datos";

/** `F(M, A[], s, w, n, x)`: un bloque, un arreglo y una tabla de punteros a registros, y un registro suelto. */
export function generatePositionProgram(seed) {
    const writer = programWriter(seed, POSITION_HELPERS, { INDIRECTO: "PONE" });
    const { pick, chance, fresh } = writer;
    const write = (depth, text) => writer.write(depth, writer.use(text));
    /** Con qué nombres se llega a lo mismo. */
    const block = ["M"];
    const table = ["s.datos"];
    const array = ["A"];
    const records = ["w"];
    const lastOf = names => chance(0.6) ? names.at(-1) : pick(names);
    const isArray = names => names === array;

    const rename = depth => pick([
        () => {
            const [names, name] = [pick([block, table]), fresh("q")];

            write(depth, `${name} = ${pick([names[0], `MISMO(${names[0]})`, `${names[0]} + 0`])}`);
            names.push(name);
        },
        () => {
            const name = fresh("B");

            write(depth, `${name} = A`);
            array.push(name);
        },
        () => {
            const name = fresh("t");

            write(depth, `${name} = s`);
            table.push(name + FIELD);
        },
        () => {
            const name = fresh("z");

            write(depth, `${name} = ${pick([lastOf(block), lastOf(table), lastOf(array)])}[0]`);
            records.push(name);
        }
    ])();
    /** Cambia a qué registro llevan las posiciones, o lo que hay en esos registros. */
    const fill = (depth, names) => {
        const name = lastOf(names);
        const record = pick(records);
        const index = fresh("i");
        const value = pick(["x + 1", "x * 1 + 1", "0", "x"]);
        const eachOne = text => {
            write(depth, `para ${index} = 0 hasta n - 1`);
            write(depth + 1, text);
        };

        if (isArray(names)) {
            return pick([
                () => eachOne(`${name}[${index}] = ${record}`),
                () => write(depth, `c = c + PONEA(${name}, ${record}, n)`),
                () => eachOne(`${name}[${index}].edad = ${value}`),
                // Todo cambia de sitio, y en el primero queda otro.
                () => write(depth, `Insertar(${name}, 0, ${record})`),
                () => write(depth, `c = c + METE(${name}, ${record})`),
                () => eachOne(`Insertar(${name}, 0, ${record})`)
            ])();
        }

        const owner = name.endsWith(FIELD) ? name.slice(0, -FIELD.length) : "s";
        const another = () => {
            const copied = fresh("e");

            write(depth, `${copied} = Reservar(Puntero, n)`);
            write(depth, `RellenarMemoria(${copied}, ${record}, n)`);

            return copied;
        };

        return pick([
            () => eachOne(`${name}[${index}] = ${record}`),
            () => eachOne(`*(${name} + ${index}) = ${record}`),
            () => write(depth, `c = c + ${pick(["PONE", "INDIRECTO"])}(${name}, ${record}, n)`),
            () => write(depth, name.endsWith(FIELD) ? `c = c + PONET(${owner}, ${record}, n)` : `RellenarMemoria(${name}, ${record}, n)`),
            () => write(depth, `RellenarMemoria(${name}, ${record}, n)`),
            () => write(depth, `CopiarMemoria(${name}, ${another()}, n)`),
            () => eachOne(`${name}[${index}].edad = ${value}`),
            () => write(depth, `c = c + EDADES(${name}, ${value}, n)`),
            // La tabla pasa a tener otro bloque.
            () => write(depth, chance(0.5) ? `${owner}${FIELD} = ${another()}` : `c = c + CAMBIA(${owner}, ${another()}, n)`)
        ])();
    };
    const search = (depth, names) => {
        const name = chance(0.6) ? names[0] : pick(names);
        const [turn, index] = [fresh("i"), fresh("i")];

        pick([
            ...Array(6).fill(() => {
                write(depth, `para ${turn} = 1 hasta n`);
                write(depth + 1, `para ${index} = 0 hasta n - 1`);
                write(depth + 2, `si ${name}[${pick([index, "0"])}].edad ${pick(["==", "==", "==", "!="])} x`);
                write(depth + 3, "retornar c");
            }),
            () => {
                write(depth, `para ${index} = 0 hasta n - 1`);
                write(depth + 1, `si ${name}[${pick([index, "0"])}].edad == x`);
                write(depth + 2, "retornar c");
            },
            () => write(depth, isArray(names) ? `c = c + HAY(${name}[0], x)` : `c = c + BUSCAR(${name}, x, n)`),
            () => write(depth, `c = c + GASTA(${pick([`${name}[0]`, `${name}[n - 1]`, pick(records)])}, n)`),
            () => {
                write(depth, `para ${index} = 0 hasta n - 1`);
                write(depth + 1, `c = c + GASTA(${name}[${index}], n)`);
            },
            () => {
                write(depth, `para ${index} = 0 hasta n - 1`);
                write(depth + 1, `si HAY(${name}[${index}], x) == 1`);
                write(depth + 2, "retornar c");
            }
        ])();
    };
    const all = () => pick([block, table, array]);
    // Con esta condición, el registro que se guarda no tiene lo que se busca.
    const isGuarded = chance(0.7);
    const depth = isGuarded ? 2 : 1;
    const chosen = all();

    if (isGuarded) {
        write(1, `si w.edad ${pick(["!=", "!=", "!=", ">"])} x`);
    }
    for (let count = pick([0, 1, 2]); count > 0; count--) {
        rename(depth);
    }
    if (chance(0.2)) {
        write(depth, `${pick(records)}.edad = ${pick(["x + 1", "0", "x"])}`);
    }

    fill(depth, chosen);

    if (chance(0.25)) {
        fill(depth, all());
    }

    search(depth, chance(0.85) ? chosen : all());

    if (isGuarded) {
        const [turn, index] = [fresh("i"), fresh("i")];

        write(1, "sino");
        write(2, `para ${turn} = 1 hasta n`);
        write(3, `para ${index} = 1 hasta n`);
        write(4, "c = c + 1");
    }

    const { source, ...program } = writer.finish("F(M, A[], s, w, n, x)", seed);

    return { ...program, source: `${LIBRARIES}${TABLES}\n${source}\n${POSITION_DRIVER}` };
}
