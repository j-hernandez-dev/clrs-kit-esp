import { pick } from "./RandomPrograms.js";

/**
 * Programas al azar con las tres clases de memoria, sin cuidar que sean correctos: casi todos
 * fallan pronto. Sirven para comprobar que un aviso del editor siempre se cumple.
 */

const HEADER = `incluir "clrs.lib.mem"
incluir "clrs.lib.tst"
incluir "clrs.lib.std"
Nodo
    clave: Entero32
    sig: Puntero
Par
    x: Entero8
    sig: Puntero
Nodo.Ver()
    escribir este.clave
Par.Ver()
    escribir este.x
Dar(p)
    retornar p
Hacer(n)
    p = Reservar(Nodo)
    p.clave = n
    p.sig = NULO
    retornar p
Quiza(n)
    si n > 1
        retornar Hacer(n)
    retornar NULO
Terminar(p)
    Liberar(p)
Propio(n)
    p = ReservarConPropiedad(Nodo)
    p.clave = n
    p.sig = NULO
    retornar p
Mirar(p)
    escribir p == NULO
`;
const START = ["n = Aleatorio(0, 1)", "p = Hacer(1)", "q = Reservar(Entero32, 3)", "r = Quiza(1)", "s = Propio(2)", "RellenarMemoria(q, 0, 3)"];
const VARIABLES = ["p", "q", "r", "s"];
const MAXIMUM_DEPTH = 2;

/**
 * @param {() => number} random
 * @param {number} count cuántos casos
 * @returns {string} cada caso es una función que siempre termina con un error, y quien la llama lo espera
 */
export function createManualProgram(random, count) {
    const cases = Array.from({ length: count }, (_, index) => {
        const statements = Array.from({ length: 6 + integer(random, 10) }, () => createStatement(random, 0)).flat();
        const lines = [...START, ...statements, "LanzarError(\"fin\")"];

        return `Caso${index}()\n${lines.map(line => `    ${line}`).join("\n")}\n`;
    });

    return [HEADER, ...cases, ...cases.map((_, index) => `AfirmarError(Caso${index}, [])\n`)].join("");
}

const integer = (random, limit) => Math.floor(random() * limit);

function createValue(random) {
    const name = () => pick(random, VARIABLES);

    return pick(random, [
        () => `Hacer(${integer(random, 9)})`, () => `Quiza(${integer(random, 4)})`, () => `Propio(${integer(random, 5)})`, () => "NULO", name,
        () => `Reservar(Entero8, ${1 + integer(random, 4)})`, () => `Reservar(Par, ${1 + integer(random, 3)})`, () => `Dar(${name()})`,
        () => `Redimensionar(${name()}, ${1 + integer(random, 4)})`, () => `Transferir(${name()})`, () => `Clonar(${name()})`,
        () => `Prestar(${name()})`, () => `PrestarMutable(${name()})`, () => `${name()}.sig`, () => `${name()} + 1`
    ])();
}

function createCondition(random) {
    const name = () => pick(random, VARIABLES);

    return pick(random, [
        () => `${name()} != NULO`, () => `${name()} == NULO`, () => "n > 0.5", () => `${name()} != NULO y n < 0.4`,
        () => `${name()} == NULO o ${name()} == NULO`, () => `no (${name()} == NULO)`, () => `${name()} != NULO y ${name()}.clave > 1`
    ])();
}

/** Las líneas de una instrucción, con la sangría que tienen entre ellas. */
function createStatement(random, depth) {
    const name = pick(random, VARIABLES);
    const member = pick(random, ["clave", "x"]);
    const block = () => Array.from({ length: 1 + integer(random, 3) }, () => createStatement(random, depth + 1)).flat().map(line => `    ${line}`);

    return pick(random, [
        ...Array(6).fill(() => [`${name} = ${createValue(random)}`]),
        () => [`Liberar(${name})`],
        () => [`Liberar(${name})`],
        () => [`escribir ${name}[${integer(random, 5) - 1}]`],
        () => [`${name}[${integer(random, 4)}] = ${pick(random, ["1", "300", "1.5", "NULO"])}`],
        () => [`*${name} = 4`],
        () => [`escribir ${name}.${member}`],
        () => [`${name}.${member} = ${pick(random, ["2", "200", "\"a\""])}`],
        () => [pick(random, [`${name}.Ver()`, `Terminar(${name})`, `Mirar(${name})`, `FinalizarPrestamo(${name})`, `escribir Tamano(${name})`, "LanzarError(\"corte\")"])],
        ...(depth > MAXIMUM_DEPTH ? [] : [
            () => [`si ${createCondition(random)}`, ...block(), ...(random() < 0.5 ? ["sino", ...block()] : [])],
            () => [`si ${createCondition(random)}`, ...block()],
            () => [
                `si ${createCondition(random)}`, ...block(), `sino si ${createCondition(random)}`, ...block(),
                ...(random() < 0.4 ? [`sino si ${createCondition(random)}`, ...block()] : []), ...(random() < 0.5 ? ["sino", ...block()] : [])
            ],
            () => [`para i${depth} = 1 hasta ${integer(random, 4)}`, ...block()],
            () => [
                `t${depth} = ${integer(random, 4)}`,
                `mientras t${depth} > 0${random() < 0.5 ? ` y ${createCondition(random)}` : ""}`, ...block(), `    t${depth} = t${depth} - 1`
            ]
        ])
    ])();
}
