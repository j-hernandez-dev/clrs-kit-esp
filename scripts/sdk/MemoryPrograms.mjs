import { pick } from "../../test/support/RandomPrograms.js";

const TYPES = [
    "Entero8", "Entero16", "Entero32", "Natural8", "Natural16", "Natural32", "Real32", "Real64", "Logico", "Caracter", "Puntero",
    "Nodo", "Par"
];
/** Valores que un tipo puede no admitir. */
const VALUES = [
    "0", "1", "-1", "127", "128", "-129", "255", "256", "65536", "2147483648", "-2147483649", "0.5", "-0.25", "1e10", "(1 / 0)", "(0 / 0)",
    "VERDAD", "FALSO", "NULO", "\"\"", "\"a\"", "\"ñ\"", "\"😀\"", "\"ab\"", "[1, 2]", "Mirar"
];
const INDEXES = ["0", "1", "2", "3", "0", "1", "i", "-1"];
const FIELDS = ["clave", "valor", "letra", "activo", "sig", "corto"];

/**
 * Las variables de todos los programas. De la memoria manual, `n` y `m` apuntan a nodos, `e` a enteros y `w` a punteros.
 * `a` y `b` son dueñas de su nodo, `s` lo es de uno compartido, `d` es una referencia débil y `l`, un préstamo.
 */
const NODES = ["n", "n", "m", "a", "a", "b", "l", "s"];
const POINTERS = ["n", "n", "m", "e", "e", "w", "a", "b", "l", "s", "d", "NULO"];

const HEADER = `incluir "clrs.lib.mem"
incluir "clrs.lib.std"
Nodo
    clave: Entero32
    valor: Real64
    letra: Caracter
    activo: Logico
    sig: Puntero
Par
    corto: Entero8
    p: Puntero
    largo: Natural16
Nuevo(clave)
    x = Reservar(Nodo)
    x.clave = clave
    x.valor = clave / 4
    x.sig = NULO
    retornar x
Propio(clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.sig = NULO
    retornar x
Comun(clave)
    x = ReservarCompartido(Nodo)
    x.clave = clave
    x.sig = NULO
    retornar x
Mismo(x)
    retornar x
Pasar(x)
    z = Transferir(x)
    retornar z
Tomar(x)
    si x != NULO
        escribir "toma", x.clave
Mirar(x)
    escribir "mira", x == NULO
Cambiar(x)
    x.clave = 99
    x = NULO
Nodo.Ver()
    escribir "ver", este.clave
Nodo.Sumar(c)
    este.clave = este.clave + c
    retornar este.clave
Nodo.Yo()
    retornar este
Nodo.Colgar(x)
    este.sig = Transferir(x)
Par.Ver()
    escribir "par", este.corto
`;

/** Cuántas instrucciones lleva cada programa, como poco, y cuántos bloques de código puede haber uno dentro de otro. */
const STATEMENTS = 6;
const EXTRA_STATEMENTS = 12;
const DEPTH = 2;

/**
 * Un programa que mezcla todo lo de `clrs.lib.mem`: punteros, dueños, préstamos y bloques compartidos en variables, campos,
 * parámetros, funciones que las usan desde dentro y bloques de código que terminan de cada forma.
 *
 * No lleva la cuenta de lo que debería pasar, así que casi todos se detienen con un error.
 */
export function createMemoryProgram(random) {
    return new MemoryProgram(random).create();
}

class MemoryProgram {
    #random;
    #lines = [];
    #names = 0;

    constructor(random) { this.#random = random; }

    create() {
        const isFunction = this.#chance(0.65);
        const indent = isFunction ? 4 : 0;

        if (isFunction) { this.#lines.push("Probar()"); }
        this.#start(indent);
        for (let count = STATEMENTS + this.#integer(EXTRA_STATEMENTS); count > 0; count -= 1) { this.#statement(indent, DEPTH, isFunction); }
        if (isFunction) { this.#lines.push(this.#pick(["escribir Probar() == NULO", "Probar()", "final = Probar()\nescribir final == NULO"])); }

        return `${HEADER}${this.#lines.join("\n")}\nescribir MemoriaEnUso()\n`;
    }

    #start(indent) {
        for (const line of [
            "i = 1", "n = Nuevo(1)", "m = ReservarEnCero(Nodo, 3)", "e = ReservarEnCero(Entero32, 4)", "w = ReservarEnCero(Puntero, 3)",
            "lista = []", "a = Propio(10)", `b = ${this.#pick(["Propio(20)", "NULO"])}`, "s = Comun(30)",
            `d = ${this.#pick(["ReferenciaDebil(s)", "NULO"])}`, `l = ${this.#pick(["NULO", "Prestar(a)"])}`
        ]) { this.#add(indent, line); }
    }

    // --- Expresiones ----------------------------------------------------------------

    #small() { return this.#pick(["0", "1", "2", "3", "i"]); }
    #index() { return this.#pick(INDEXES); }
    /** Un nodo, o uno de los de su bloque. */
    #node() { return this.#pick(NODES) + (this.#chance(0.35) ? `[${this.#index()}]` : ""); }

    #number(depth = 1) {
        return depth <= 0 ? this.#small() : this.#choose([
            [8, () => this.#small()],
            [2, () => `(${this.#number(depth - 1)} + ${this.#number(depth - 1)})`],
            [3, () => `${this.#node()}.clave`],
            [2, () => this.#pick([`e[${this.#index()}]`, "*e"])],
            [1, () => `(${this.#pointer(depth - 1)} - ${this.#pointer(depth - 1)})`],
            [1, () => `Tamano(${this.#pick([...TYPES, "e", "n", "w"])})`],
            [1, () => `Alineacion(${this.#pick(TYPES)})`],
            [1, () => `Desplazamiento(${this.#pick(["Nodo.clave", "Nodo.valor", "Nodo.letra", "Nodo.sig", "Par.p", "Par.largo"])})`],
            [1, () => this.#pick(["MemoriaEnUso()", "PicoMemoria()"])],
            [1, () => this.#pick(["CompararMemoria(e, e + 1, 2)", "ContarReferencias(s)", "ContarReferencias(d)"])],
            [1, () => this.#pick(VALUES)]
        ]);
    }

    #pointer(depth = 1) {
        return depth <= 0 ? this.#pick(POINTERS) : this.#choose([
            [6, () => this.#pick(POINTERS)],
            [3, () => `(${this.#pointer(depth - 1)} ${this.#pick(["+", "-"])} ${this.#index()})`],
            [3, () => `Direccion(${this.#pick([`${this.#pick(NODES)}[${this.#index()}]`, `e[${this.#index()}]`, "*e", "*n", "*w"])})`],
            [2, () => `Direccion(${this.#node()}.${this.#pick(FIELDS)})`],
            [2, () => `${this.#node()}.sig`],
            [1, () => this.#pick([`w[${this.#index()}]`, "*w"])],
            [1, () => `Mismo(${this.#pointer(depth - 1)})`],
            [2, () => `(${this.#pointer(depth - 1)} ${this.#pick(["o", "y"])} ${this.#pointer(depth - 1)})`],
            [1, () => `BuscarEnMemoria(e, ${this.#pick(["0", "4", "9"])}, 3)`],
            [1, () => this.#reserve()],
            [1, () => this.#loan()]
        ]);
    }

    #reserve() {
        const type = this.#pick(TYPES);
        const count = this.#chance(0.8) ? this.#pick(["1", "2", "3", "4"]) : this.#pick(VALUES);

        return this.#pick([
            `Reservar(${type}, ${count})`, `ReservarEnCero(${type}, ${count})`,
            `ReservarAlineado(${type}, ${count}, ${this.#pick(["8", "16", "32", "64", "3", "0"])})`, `Nuevo(${this.#small()})`
        ]);
    }

    /** Algo que puede ser el dueño de un bloque. */
    #owner() {
        return this.#choose([
            [4, () => `Propio(${this.#small()})`],
            [3, () => `Transferir(${this.#pick(["a", "b", "a.sig", "b.sig", "a[0].sig", "s.sig", "l.sig"])})`],
            [2, () => `Clonar(${this.#pick(["a", "b", "s", "l", "n"])})`],
            [2, () => `Comun(${this.#small()})`],
            [2, () => `Compartir(${this.#pick(["s", "l", "a", "s.sig"])})`],
            [1, () => `ReservarConPropiedad(${this.#pick(["Nodo", "Puntero", "Entero32"])}, ${this.#pick(["1", "2"])})`],
            [1, () => `Pasar(${this.#pick(["Transferir(a)", "Transferir(b)", "Propio(1)", "Prestar(a)", "NULO"])})`],
            [1, () => this.#pick(["a", "b", "s", "l", "NULO"])]
        ]);
    }

    #loan() {
        return this.#pick([
            "Prestar(a)", "Prestar(b)", "PrestarMutable(a)", "PrestarMutable(b)", "Prestar(s)", "Prestar(d)", "Prestar(a.sig)", "PrestarMutable(l)",
            "Prestar(l)", "NULO", "l"
        ]);
    }

    /** Lo que recibe una función del programa. */
    #argument() {
        return this.#pick([
            "a", "b", "Transferir(a)", "Prestar(b)", "PrestarMutable(a)", "l", "Propio(3)", "Comun(4)", "Compartir(s)", "s", "n", "NULO", "a.sig",
            "Transferir(b.sig)"
        ]);
    }

    #condition() {
        return this.#pick([
            "a == NULO", "n != NULO y n.clave > 1", "l == NULO o l.clave < 3", "b", "s.clave == 1", "no a", "VERDAD", "FALSO", "EstaVigente(d)",
            "Propio(2) != NULO", "Propio(1).clave == 1", "ContarReferencias(s) == 1", `${this.#small()} < ${this.#small()}`, "(a o b) == NULO"
        ]);
    }

    // --- Instrucciones --------------------------------------------------------------

    #statement(indent, depth, isFunction) {
        const add = text => this.#add(indent, text);

        this.#choose([
            [8, () => add(`escribir ${this.#number(2)}, ${this.#number()}`)],
            [5, () => add(`escribir ${this.#pointer(2)} ${this.#pick(["==", "!=", "<", "<=", ">", ">="])} ${this.#pointer(2)}`)],
            [2, () => add(`escribir ${this.#pointer()}`)],
            [6, () => add(`${this.#node()}.${this.#pick(["clave", "clave", "valor", "letra", "activo"])} = ${this.#value()}`)],
            [4, () => add(`${this.#pick(["n", "m", `m[${this.#index()}]`])}.sig = ${this.#pointer()}`)],
            [4, () => add(`${this.#pick([`e[${this.#index()}]`, "*e", "*(e + 1)", "*n"])} = ${this.#value()}`)],
            [2, () => add(`${this.#pick([`w[${this.#index()}]`, "*w"])} = ${this.#pointer()}`)],
            [3, () => add(`${this.#pick(["n", "m"])} = ${this.#pick([`Nuevo(${this.#small()})`, this.#pointer()])}`)],
            [2, () => add(`e = ${this.#pick(["Reservar(Entero32, 4)", "e + 1", "e - 1", "Redimensionar(e, 6)", "Redimensionar(e, 2)", "ReservarEnCero(Entero16, 4)"])}`)],
            [2, () => add(`Liberar(${this.#pick(["n", "m", "e", "w", "a", "b", "s", "l", "n + 1", "w[0]", "NULO"])})`)],
            [2, () => add(this.#pick([
                "CopiarMemoria(e + 1, e, 2)", "MoverMemoria(e + 1, e, 3)", "RellenarMemoria(e, 7, 4)", "CopiarMemoria(n, m, 1)", "CopiarMemoria(a, b, 1)",
                "RellenarMemoria(w, NULO, 2)", "RellenarMemoria(e, 0.5, 1)", "MoverMemoria(w, w + 1, 1)"
            ]))],
            [10, () => add(`${this.#pick(["a", "b", "s"])} = ${this.#owner()}`)],
            [4, () => add(`${this.#pick(["a", "b", "s", "a[0]"])}.sig = ${this.#owner()}`)],
            [5, () => add(`l = ${this.#loan()}`)],
            [2, () => add(`d = ${this.#pick(["ReferenciaDebil(s)", "ReferenciaDebil(a)", "NULO", "ReferenciaDebil(l)", "d"])}`)],
            [2, () => add("escribir EstaVigente(d), d == NULO")],
            [2, () => add(`FinalizarPrestamo(${this.#pick(["l", "l", "a"])})`)],
            [3, () => add(`${this.#pick(["Tomar", "Mirar", "Cambiar", "Mismo"])}(${this.#argument()})`)],
            [3, () => add(`${this.#pick([...NODES, "Prestar(a)", "n[1]", "a.sig"])}.${this.#pick(["Ver()", "Sumar(2)", "Yo()", "Colgar(Propio(8))", "Ver(1)"])}`)],
            [2, () => add(`lista = [${this.#argument()}, ${this.#small()}]`)],
            [2, () => add(`Agregar(lista, ${this.#argument()})`)],
            [2, () => this.#loop(indent)],
            ...(depth <= 0 ? [] : [
                [7, () => this.#selection(indent, depth, isFunction)],
                [3, () => this.#repeat(indent, depth, isFunction)],
                [2, () => this.#innerFunction(indent)]
            ]),
            ...(isFunction ? [[1, () => add(`retornar ${this.#pick([...this.#returned(), "(a o b)", "(l y a)"])}`)]] : [])
        ]);
    }

    #value() { return this.#chance(0.7) ? this.#number() : this.#pick(VALUES); }
    #returned() { return ["a", "b", "l", "s", "n", "NULO", "Transferir(a)", "Prestar(a)", "a.sig"]; }

    #block(indent, depth, isFunction) {
        for (let count = 1 + this.#integer(3); count > 0; count -= 1) { this.#statement(indent + 4, depth - 1, isFunction); }
    }

    #selection(indent, depth, isFunction) {
        this.#add(indent, `si ${this.#condition()}`);
        this.#block(indent, depth, isFunction);
        if (this.#chance(0.3)) {
            this.#add(indent, `sino si ${this.#condition()}`);
            this.#block(indent, depth, isFunction);
        }
        if (this.#chance(0.5)) {
            this.#add(indent, "sino");
            this.#block(indent, depth, isFunction);
        }
    }

    #repeat(indent, depth, isFunction) {
        if (this.#chance(0.5)) {
            this.#add(indent, `para ${this.#name("k")} = ${this.#pick(["1 hasta 2", "0 hasta 1", "2 bajahasta 1"])}`);
        } else {
            const name = this.#name("vuelta");

            this.#add(indent, `${name} = 2`);
            this.#add(indent, `mientras ${name} > 0${this.#chance(0.4) ? ` y ${this.#condition()}` : ""}`);
            this.#add(indent + 4, `${name} = ${name} - 1`);
        }
        this.#block(indent, depth, isFunction);
    }

    /** Un ciclo que recorre un bloque con un puntero. */
    #loop(indent) {
        const name = this.#name("p");
        const start = this.#pick(["e", "e", "n", "a", "Direccion(e[0])", "w"]);

        this.#add(indent, `para ${name} = ${start} ${this.#pick(["hasta e + 2", "hasta e + 3 paso 2", "bajahasta e", "hasta n + 1"])}`);
        this.#add(indent + 4, `escribir ${this.#pick([`*${name}`, `${name} - e`, `${name} == e`])}`);
    }

    /** Una función que usa las variables de la que la contiene. */
    #innerFunction(indent) {
        const name = this.#name("Dentro");

        this.#add(indent, `${name}()`);
        this.#add(indent + 4, `escribir ${this.#pick(["a", "l", "n", "b"])} == NULO`);
        if (this.#chance(0.5)) { this.#add(indent + 4, `retornar ${this.#pick(this.#returned())}`); }
        this.#add(indent, this.#pick([`${name}()`, `escribir ${name}() == NULO`]));
    }

    // --- Azar -----------------------------------------------------------------------

    #add(indent, text) { this.#lines.push(" ".repeat(indent) + text); }
    #name(prefix) { return `${prefix}${this.#names += 1}`; }
    #pick(items) { return pick(this.#random, items); }
    #chance(probability) { return this.#random() < probability; }
    #integer(limit) { return Math.floor(this.#random() * limit); }

    /** Una de las opciones. Cada una lleva delante cuántas veces cuenta. */
    #choose(options) {
        let place = this.#random() * options.reduce((total, [weight]) => total + weight, 0);

        return options.find(([weight]) => (place -= weight) < 0)[1]();
    }
}
