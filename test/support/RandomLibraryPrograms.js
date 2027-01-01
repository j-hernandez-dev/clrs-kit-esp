import { contrastExtremes } from "./ExtremeCases.js";
import { programWriter } from "./RandomCallPrograms.js";

/**
 * Programas al azar con funciones de la biblioteca estándar, y con qué se prueba cada uno.
 *
 * Usan lo que más fácil es creer sin que sea cierto: que una cadena o un arreglo siguen midiendo lo mismo, que una función recibida no
 * cambia nada, o que una llamada termina siempre. No buscan el caso más caro ni el más barato, sino que ninguno contradiga lo que se afirma.
 */

const list = (size, value) => Array.from({ length: size }, (_, index) => value(index));

/** Las dos medidas valen lo mismo: un arreglo o una cadena de `n`, y `n`. */
const planOf = (sizes, inputs) => Object.freeze({
    sizes, dimensions: ["n", "m"], series: [{ name: "entradas", variables: size => ({ n: size, m: size }), inputs }]
});

const indent = lines => lines.map(line => `    ${line}`);

/** Escribe un bloque con instrucciones al azar. `write` recibe cuántos niveles le quedan, y da las líneas de una instrucción. */
const blockOf = (count, write) => list(count, () => write()).flat();

/** `F(p, n)` que escribe cadenas con cantidades que cambian. */
export function generateTextProgram(seed) {
    const { random, pick, chance, fresh, write, finish } = programWriter(seed, {});
    const loops = [];
    const size = () => pick([...loops, ...loops, "n", "n", "k", "k"]);
    const amount = () => pick([size, size, () => pick(["3", "5", "n - 1"]), () => `${size()} + 1`, () => `2 * ${size()}`, () => `Piso(${size()} / 2)`])();
    const text = () => pick(["s", "t", "u", "s", "t", "p", '"ab"', '"x"']);
    const written = () => pick([
        () => `Repetir(${text()}, ${amount()})`, () => `Repetir("a", ${amount()})`, () => `RellenarInicio(${text()}, ${amount()}, "-")`,
        () => `RellenarFin(${text()}, ${amount()}, " ")`, () => `Reemplazar(p, "q", ${pick(['"xy"', '""', "p", text()])})`,
        () => `ReemplazarPrimero(${text()}, "q", ${text()})`
    ])();
    const read = () => pick([
        () => `escribir AMayusculas(${text()})`, () => `escribir Recortar(${text()})`, () => `c = c + Comparar(${text()}, ${text()})`,
        () => `c = c + Longitud(Lineas(${text()}))`, () => `c = c + Longitud(${written()})`, () => `c = c + IndiceDe(${text()}, "no")`,
        () => `c = c + ANumero(EmpiezaCon(${text()}, ${text()}))`, () => `c = c + Longitud(Dividir(${text()}, "q"))`
    ])();
    const statement = () => {
        const kind = random();

        if (kind < 0.35) { return [`${pick(["s", "t", "u"])} = ${written()}`]; }
        if (kind < 0.55) { return [read()]; }
        if (kind < 0.68) { return [`k = ${pick(["0", "n", "1", "2", "k + 1", "Piso(k / 2)"])}`]; }
        if (loops.length === 2) { return [read()]; }

        const index = fresh("i");

        if (kind < 0.92) {
            loops.push(index);
            const body = blockOf(pick([1, 2, 3]), statement);
            loops.pop();

            return [`para ${index} = 1 hasta ${pick(["n", "n", "Piso(n / 2)", "4"])}`, ...indent(body)];
        }

        const shrinks = chance(0.5);

        loops.push(index);
        const body = blockOf(pick([1, 2]), statement);
        loops.pop();

        return [
            `${index} = ${shrinks ? "n" : "1"}`, `mientras ${index} ${shrinks ? "> 1" : "< n"}`,
            ...indent([...body, `${index} = ${shrinks ? `Piso(${index} / 2)` : `${index} * 2`}`])
        ];
    };

    write(1, `k = ${pick(["0", "1", "n", "3"])}`);
    for (const name of ["s", "t", "u"]) { write(1, `${name} = ${pick(['""', '"ab"', "p"])}`); }
    for (const line of blockOf(pick([2, 3, 4, 5]), statement)) { write(1, line); }

    return finish("F(p, n)", seed);
}

/** `F(A[], n)` que llena, vacía y copia arreglos. */
export function generateArrayFunctionProgram(seed) {
    const { random, pick, chance, fresh, write, finish } = programWriter(seed, {});
    const loops = [];
    let depth = 0;
    const array = () => chance(0.25) ? "A" : pick(["P", "Q", "T"]);
    const amount = () => pick(["n", "n", "3", "5", ...loops, ...loops, "n - 1", "2 * n", `Longitud(${array()})`, "Piso(n / 2)"]);
    const value = () => pick([
        "0", "7", "n", "1", "[1, 2]", ...loops, `Ultimo(${array()})`, chance(0.3) ? array() : "1", chance(0.3) ? `Rellenar([], 0, ${amount()})` : "2"
    ]);
    const read = () => pick([
        `BuscarBinario(${array()}, ${amount()})`, `UltimoIndiceDe(${array()}, -1)`, `IndiceDe(${array()}, -1)`, `Ultimo(${array()})`,
        `Longitud(${array()})`, `TipoDe(Copiar(${array()}))`, `Contiene(${array()}, -2)`
    ]);
    const change = () => pick([
        `${array()}[${pick(["0", "2", ...loops])}] = ${value()}`, `Agregar(${array()}, ${value()})`, `Agregar(${array()}, ${value()})`,
        `ExtraerUltimo(${array()})`, `x = ExtraerUltimo(${array()})`, `Rellenar(${array()}, ${value()}, ${amount()})`, `Invertir(${array()})`,
        `Eliminar(${array()}, -1)`, `Insertar(${array()}, 0, 1)`
    ]);
    const created = () => pick([
        "[]", `Rellenar([], ${value()}, ${amount()})`, `Copiar(${array()})`, `Rellenar(${array()}, ${value()}, ${amount()})`, array(),
        `${array()} o []`, `Rellenar([], Rellenar([], 0, ${amount()}), ${amount()})`
    ]);
    const nested = (count, index = null) => {
        depth += 1;
        if (index) { loops.push(index); }
        const body = blockOf(count, statement);
        if (index) { loops.pop(); }
        depth -= 1;

        return indent(body);
    };
    const statement = () => {
        const kind = random();

        if (kind < 0.2) { return [`${pick(["P", "Q", "T"])} = ${created()}`]; }
        if (kind < 0.5 || depth === 2) { return [change()]; }
        if (kind < 0.65) { return [`c = c + ANumero(${read()} != 0)`]; }
        if (kind < 0.85) {
            const limit = pick(["n", "n", `Longitud(${array()})`, "Piso(n / 2)", "4", ...loops]);
            const index = fresh("i");

            return [`para ${index} = 1 hasta ${limit}`, ...nested(pick([1, 2]), index)];
        }
        if (kind < 0.95) {
            const source = array();

            return [
                `mientras ${pick([`Longitud(${source}) > 0`, `no EsVacia(${source})`])}`,
                `    ${pick([
                    `${array()}[${pick(["0", "x % 5", "c % 3"])}] = ExtraerUltimo(${source})`, `Agregar(${array()}, ExtraerUltimo(${source}))`,
                    `ExtraerUltimo(${source})`, `x = ExtraerUltimo(${source})`, `c = c + ANumero(ExtraerUltimo(${source}) == 0)`
                ])}`,
                ...chance(0.4) ? nested(1) : []
            ];
        }

        return ["si c % 2 == 0", ...nested(1)];
    };

    write(1, "x = 0");
    for (const name of ["P", "Q", "T"]) { write(1, `${name} = ${pick(["[]", "[]", "Rellenar([], 0, n)", "[1, 2, 3]"])}`); }
    for (const line of blockOf(pick([2, 3, 4, 5, 6]), statement)) { write(1, line); }

    return finish("F(A[], n)", seed);
}

const RECEIVERS = `Doble(x)
    retornar 2 * ANumero(x)
Par(x)
    retornar ANumero(x) % 2 == 0
Suma(a, b)
    retornar ANumero(a) + ANumero(b)
Cuenta(x)
    s = 0
    para i = 1 hasta x
        s = s + i
    retornar s
Divide(x)
    t = x
    c = 0
    mientras t > 1
        t = Piso(t / 2)
        c = c + 1
    retornar c
Aplica(f, x)
    retornar f(x)
Compone(f, g, x)
    retornar f(g(x))
Recorre(A[], f)
    t = 0
    para i = 0 hasta Longitud(A) - 1
        t = Suma(t, f(A[i]))
    retornar t
Repite(f, n)
    si n <= 0
        retornar 0
    f(n)
    retornar Repite(f, n - 1)
Mitades(f, n)
    si n <= 1
        retornar f(n)
    retornar Mitades(f, Piso(n / 2))
`;

/** `F(A[], n)` que pasa a otras funciones las del programa, las de la biblioteca y las que declara dentro. */
export function generateReceivedProgram(seed) {
    const { random, pick, chance, fresh, write, finish } = programWriter(seed, {});
    /** Las que se declaran dentro, por lo que reciben: un dato, dos, o uno para contestar VERDAD o FALSO. */
    const own = { one: [], two: [], test: [] };
    const one = () => pick(["Doble", "Par", "Divide", "Absoluto", "Cuenta", ...own.one, ...own.one, ...own.test]);
    const two = () => pick(["Suma", "Maximo", ...own.two]);
    const condition = () => pick(["Par", "EsNumero", ...own.test]);
    const named = () => pick(["A", "A", "B"]);
    const array = () => chance(0.25) ? pick([`Mapear(${named()}, ${one()})`, `Filtrar(${named()}, ${condition()})`]) : named();
    const amount = () => pick(["n", "n", "3", "Piso(n / 2)", `Longitud(${named()})`]);
    const inner = () => {
        const name = fresh("Dentro");
        const kind = pick(["one", "one", "one", "two", "test"]);
        const [parameters, body] = {
            two: () => ["a, b", [pick(["retornar Suma(a, b)", "retornar Suma(a, k)"])]],
            test: () => ["x", [`retornar ANumero(x) > ${pick(["k", "n", "3"])}`]],
            one: () => ["x", pick([
                ["retornar Suma(x, k)"], [`para i = 1 hasta ${pick(["n", "k", "Longitud(B)"])}`, "    t = i", "retornar x"], ["Agregar(v, 1)", "retornar x"],
                ["si Longitud(B) > 1000", "    Agregar(B, x)", "retornar x"], [`retornar Aplica(${one()}, x)`], ["ExtraerUltimo(v)", "retornar n"],
                ["k = ANumero(x)", "retornar k"], ["k = 2", `c = ${one()}(x)`, "retornar k"], [`retornar ${one()}(x)`]
            ])]
        }[kind]();

        own[kind].push(name);
        return [`${name}(${parameters})`, ...indent(body)];
    };
    const use = () => pick([
        () => `Mapear(${array()}, ${one()})`, () => `c = Suma(c, Reducir(${array()}, ${two()}, 0))`, () => `c = Suma(c, Alguno(${array()}, ${condition()}))`,
        () => `c = Suma(c, Todos(${array()}, ${condition()}))`, () => `c = IndiceSi(${array()}, ${condition()})`, () => `B = Mapear(${array()}, ${one()})`,
        () => `B = Filtrar(${array()}, ${condition()})`, () => `c = Aplica(${one()}, ${amount()})`, () => `c = Compone(${one()}, ${one()}, ${amount()})`,
        () => `c = Recorre(${array()}, ${one()})`, () => `Repite(${one()}, ${amount()})`, () => `c = Mitades(${one()}, ${amount()})`, () => `Ordenar(${array()})`,
        () => `Invertir(${array()})`, () => "Agregar(B, n)", () => `c = Longitud(${array()})`, () => `c = Suma(c, ${one()}(${amount()}))`
    ])();
    const statement = depth => {
        const kind = depth === 0 ? random() : 1;

        return kind < 0.15 ? [`para ${fresh("j")} = 1 hasta ${pick(["n", "4", "Longitud(B)", "Longitud(A)"])}`, ...indent(statement(1))]
            : kind < 0.22 ? [`si Longitud(B) ${pick(["<", ">", "==", "<="])} Longitud(A)`, ...indent(statement(1))]
                : [use()];
    };

    write(1, `k = ${pick(["3", "n", "Piso(n / 2)"])}`);
    write(1, "v = []");
    write(1, `B = ${pick(["Copiar(A)", "Rellenar([], 2, n)", "[1, 2, 3]", "Mapear(A, Doble)", "Filtrar(A, Par)"])}`);
    for (const line of blockOf(pick([0, 1, 2]), inner)) { write(1, line); }
    if (chance(0.3)) {
        write(1, `g = ${pick(["Doble", "Divide", "Cuenta"])}`);
        own.one.push("g");
    }
    for (const line of blockOf(pick([1, 2, 3]), () => statement(0))) { write(1, line); }

    const { source, ...program } = finish("F(A[], n)", seed);

    return { ...program, source: RECEIVERS + source };
}

/** El mensaje de los errores que lanzan a propósito los programas. */
const OWN_ERROR = /^(?:propio|Se terminó el programa con «TerminarPrograma\(1\)»\.)$/u;

/** `F(A[], n)` y las funciones a las que llama, que fallan o atrapan fallos. */
export function generateErrorProgram(seed) {
    const { random, pick, chance, fresh } = programWriter(seed, {});
    /** Las que ya están escritas: cómo se llaman y qué reciben. */
    const written = [];
    const condition = (names, index) => pick([
        ...names.includes("n") ? ["n < 0", "n > 10", "n == 7", "n % 2 == 1", "n > 20", "n <= 0"] : [],
        ...names.includes("k") ? ["k < 0", "k > 5", "k == 3", "k % 3 == 0"] : [],
        ...names.includes("A") ? ["Longitud(A) == 0", "A[0] > 5", "A[0] < 0", "Longitud(A) > 20", "EsVacia(A)", "no EsNumero(A[0])"] : [],
        ...index && names.includes("A") ? [`A[${index}] < 0`, `A[${index}] < 0`, `A[${index}] == 7`, `A[${index}] > 1000`] : [],
        ...index ? [`${index} > 20`, `${index} == 3`] : []
    ]);
    const fail = () => pick([
        'LanzarError("propio")', 'LanzarError("propio")', 'LanzarError("propio")', "TerminarPrograma(1)", 'retornar LanzarError("propio")'
    ]);
    const argument = (name, names, index) => name === "A" ? "A" : pick([
        ...names.includes("n") ? ["n", "n", "Piso(n / 2)", "n - 1"] : [], ...names.includes("k") ? ["k", "k - 1"] : [],
        ...names.includes("A") ? ["Longitud(A)"] : [], ...index ? [index] : [], "3", "0", "-1"
    ]);
    /** Una llamada a alguna de las que ya están escritas, con `Intentar` o sin él. */
    const call = (names, index, attempts = 0.45) => {
        const known = written.filter(({ parameters }) => !parameters.includes("A") || names.includes("A"));

        if (known.length === 0) { return null; }

        const { name, parameters } = pick(known);
        const values = parameters.map(parameter => argument(parameter, names, index)).join(", ");

        return chance(attempts) ? `Intentar(${name}, [${values}])` : `${name}(${values})`;
    };
    const value = (names, index) => (chance(0.75) ? call(names, index) : null) ?? pick(["1", ...names.filter(name => name !== "A"), ...index ? [index] : []]);
    const statement = (names, depth, index) => {
        const kind = random();

        if (kind < 0.14) { return [`Asegurar(no (${condition(names, index)}), "propio")`]; }
        if (kind < 0.26) { return [`si ${condition(names, index)}`, ...chance(0.3) ? ['    escribir "x"'] : [], `    ${fail()}`]; }
        if (kind < 0.34) { return [`si ${condition(names, index)}`, "    retornar 1"]; }
        if (kind < 0.5 && depth < 2) {
            const inner = fresh("i");
            const limit = pick([...names.includes("n") ? ["1 hasta n", "1 hasta n"] : [], ...names.includes("k") ? ["1 hasta k"] : [],
                ...names.includes("A") ? ["0 hasta Longitud(A) - 1"] : [], "1 hasta 4"]);

            return [`para ${inner} = ${limit}`, ...indent(blockOf(pick([1, 2]), () => statement(names, depth + 1, inner)))];
        }
        if (kind < 0.8) { return [`${fresh("x")} = ${value(names, index)}`]; }
        if (kind < 0.86) { return [call(names, index, 0) ?? "escribir 1"]; }
        if (kind < 0.92) { return ["si ObtenerError() != NULO", `    ${pick(['LanzarError("propio")', 'escribir "falló"', "retornar 0"])}`]; }
        if (kind < 0.95) {
            const name = fresh("y");

            return [`${name} = ${value(names, index)}`, `si ${name} == NULO`, `    ${pick(["retornar 2", 'escribir "nada"'])}`];
        }

        return ["escribir 1"];
    };
    const header = (name, parameters) => `${name}(${parameters.map(parameter => parameter === "A" ? "A[]" : parameter).join(", ")})`;
    const plain = () => {
        const parameters = pick([["n"], ["k"], ["A", "n"], ["A"], ["A", "k"]]);
        const name = fresh("G");
        const body = blockOf(pick([1, 2, 3, 4]), () => statement(parameters, 0, null));

        written.push({ name, parameters });
        return [header(name, parameters), ...indent([...body, ...chance(0.6) ? ["retornar 1"] : []])];
    };
    const recursive = () => {
        const parameters = chance(0.3) ? ["A", "n"] : ["n"];
        const name = fresh("R");
        const values = [...parameters.slice(0, -1), pick(["n - 1", "Piso(n / 2)", "n - 2"])].join(", ");
        const itself = `${name}(${values})`;

        written.push({ name, parameters });
        return [header(name, parameters), ...indent([
            ...chance(0.6) ? pick([['Asegurar(n >= 0, "propio")'], ["si n < 0", '    LanzarError("propio")'], ['Asegurar(EsEntero(n) y n >= 0, "propio")']]) : [],
            ...pick([["si n <= 1", "    retornar 1"], ["si n <= 0", '    LanzarError("propio")'], ["si n <= 0", "    retornar 0"]]),
            ...chance(0.4) ? ["para j = 1 hasta n", "    escribir j"] : [],
            ...pick([
                [`retornar ${itself}`], [`retornar ${itself} + 1`], [`z = ${itself}`, "retornar z"], [`z = Intentar(${name}, [${values}])`, "retornar 1"],
                [itself, "retornar n"]
            ])
        ])];
    };
    const helpers = blockOf(pick([1, 2, 3, 4]), () => chance(0.25) ? recursive() : plain());

    return Object.freeze({
        seed, functionName: "F",
        source: [...helpers, "F(A[], n)", ...indent([...blockOf(pick([1, 2, 3, 4]), () => statement(["A", "n"], 0, null)), "retornar 1"])].join("\n")
    });
}

/** Arreglos que pasan todas las comprobaciones, o que fallan al principio, a la mitad, al final o en todas partes. */
const CHECKED_ARRAYS = [() => null, index => index === 0 ? -1 : null, (index, size) => index === size >> 1 ? -1 : null, (index, size) => index === size ? -1 : null, () => 7, () => 8]
    .map(special => size => list(size + 1, index => special(index, size) ?? index * 7 % 5 + 1));

export const LIBRARY_FAMILIES = Object.freeze([
    {
        name: "cadenas", title: "cadenas que se escriben con cantidades que cambian", count: 60,
        generate: generateTextProgram, plan: planOf([16, 32, 64, 128], size => [["q".repeat(size), size]])
    },
    {
        name: "arreglos", title: "arreglos que se llenan, se vacían y se copian", count: 60,
        generate: generateArrayFunctionProgram, plan: planOf([16, 32, 64, 128], size => [[list(size, index => index), size]])
    },
    {
        name: "funciones", title: "funciones que se pasan a otras", count: 60,
        generate: generateReceivedProgram, plan: planOf([16, 32, 64, 128], size => [[list(size, index => index), size]])
    },
    {
        name: "errores", title: "funciones que fallan y que atrapan fallos", count: 60,
        generate: generateErrorProgram, plan: planOf([16, 32, 64, 128], size => CHECKED_ARRAYS.flatMap(array => [[array(size), size], [array(size + 1), size + 1]]))
    }
]);

/** Lo que se afirma del costo de `F`, contra lo que ocurre al ejecutarla, también si falla. */
export const contrastLibraryProgram = ({ plan }, { source }) => contrastExtremes(source, plan, { budget: 2_000_000, isReached: false, ownError: OWN_ERROR });
