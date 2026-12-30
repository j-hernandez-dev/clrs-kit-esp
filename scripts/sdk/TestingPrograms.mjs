import { pick } from "../../test/support/RandomPrograms.js";

/** Valores que se parecen: la explicación de una diferencia depende de en qué se distinguen. */
const TEXTS = [
    "\"\"", "\"a\"", "\"A\"", "\"canción\"", "\"cancion\"", "\"CANCIÓN\"", "\"hola mundo\"", "\" hola  mundo \"", "\"holamundo\"", "\"ñandú\"",
    "\"nandu\"", "\"Å\"", "\"una cadena larga\"", "\"una cadena larga y otra\"", "\"una cadena corta\"", "\"di \\\"sí\\\"\\n\"", "\"😀 a\"", "\"😁 a\"",
    "\"3\"", "\"VERDAD\"", "\"ana\"", "\"banana\""
];
const NUMBERS = [
    "0", "-0", "1", "2", "3", "-1", "0.1", "0.3", "(0.1 + 0.2)", "1.1", "1e21", "1e-7", "123456.7", "(1 / 0)", "(-1 / 0)", "(0 / 0)", "(1 / 3)",
    "0.333333333", "1000000", "1000000.5", "2.5"
];
const OTHERS = ["NULO", "VERDAD", "FALSO", "Doble", "Longitud", "Una()", "Nada()"];
const TOLERANCES = ["0", "0.1", "1e-9", "0.5", "1", "(1 / 0)", "-1", "\"1\"", "(0 / 0)"];

/** Funciones que fallan, o no, según lo que reciben. */
const TARGETS = ["Doble", "Resta", "Lee", "Recorre", "Afirma", "Omite", "Longitud", "LanzarError", "Nada", "NULO", "AfirmarError"];

const TESTS = 10;
const DEPTH = 3;

/** Un archivo de pruebas: afirmaciones sobre valores al azar, casos con datos y un código que medir. */
export function createTestingProgram(random) {
    const tests = Array.from({ length: TESTS }, (_, index) => createTest(random, index));

    return `incluir "clrs.lib.tst"
incluir "clrs.lib.std"
Doble(x)
    retornar x * 2
Una()
    retornar 1
Nada()
    x = 1
Resta(a, b)
    si b > a
        LanzarError("Saldo insuficiente")
    retornar a - b
Lee(n)
    x = 0
    para i = 1 hasta n
        leer x
        escribir x
    retornar x
Afirma(x)
    AfirmarVerdadero(x)
Omite(x)
    OmitirPrueba(x)
Recorre(lista, i)
    retornar lista[i]
Recorrido(a, b)
    total = 0
${createBlock(random, DEPTH).map(line => `    ${line}`).join("\n")}
    retornar total + a
${tests.join("\n")}
`;
}

function createTest(random, index) {
    const body = Array.from({ length: 1 + Math.floor(random() * 3) }, () => createStatement(random)).flat();
    const lines = [...body, createAssertion(random)].map(line => `    ${line}`).join("\n");

    if (random() < 0.7) { return `Probar${index}()\n${lines}`; }

    const rows = Array.from({ length: Math.floor(random() * 4) }, () =>
        random() < 0.08 ? createValue(random) : `[${createValue(random)}, ${createValue(random)}${random() < 0.05 ? ", 1" : ""}]`);

    return `Casos${index}()\n    retornar ${random() < 0.05 ? createValue(random) : `[${rows.join(", ")}]`}\nProbar${index}(p, q)\n${lines}\n    ` +
        `${pick(random, ["AfirmarIgual", "AfirmarDistinto", "AfirmarContiene"])}(p, q)`;
}

function createStatement(random) {
    const value = () => createValue(random);

    return pick(random, [
        () => [`escribir ${value()}, ${value()}`],
        () => [`escribir Recorrido(${pick(random, NUMBERS)}, ${value()})`],
        () => ["salida = ObtenerSalida()", "escribir Longitud(salida), salida"],
        () => [`PrepararEntrada(${random() < 0.1 ? value() : `[${value()}, ${pick(random, NUMBERS)}, ${pick(random, TEXTS)}]`})`,
            `escribir Lee(${Math.floor(random() * 5)})`],
        () => [createAssertion(random)],
        () => [`f = ${pick(random, TARGETS)}`, `argumentos = [${Array.from({ length: Math.floor(random() * 3) }, () => withoutFunctions(value())).join(", ")}]`,
            `escribir AfirmarError(f, ${random() < 0.05 ? value() : "argumentos"})`],
        () => ["si Recorrido(1, 2) > 3", `    ${createAssertion(random)}`]
    ])();
}

/** Comparar una función o leer sus posiciones no da lo mismo en el SDK, a propósito: ver docs/sdk/programas-de-referencia.md. */
function withoutFunctions(value) {
    return value.replace(/\b(?:Doble|Longitud)\b/gu, "NULO");
}

function createAssertion(random) {
    const value = () => createValue(random);
    const same = value();

    return pick(random, [
        () => `AfirmarIgual(${value()}, ${value()})`,
        () => `AfirmarIgual(${same}, ${random() < 0.7 ? same : value()})`,
        () => `AfirmarIgual([${same}, [${value()}]], [${same}, [${value()}]])`,
        () => `AfirmarDistinto(${same}, ${random() < 0.5 ? same : value()})`,
        () => `AfirmarVerdadero(${random() < 0.7 ? `${pick(random, NUMBERS)} < ${pick(random, NUMBERS)}` : value()})`,
        () => `AfirmarFalso(${random() < 0.7 ? `${value()} == ${value()}` : value()})`,
        () => `AfirmarAproximado(${pick(random, NUMBERS)}, ${random() < 0.9 ? pick(random, NUMBERS) : value()}, ${pick(random, TOLERANCES)})`,
        () => `AfirmarContiene(${value()}, [${value()}, ${value()}, ${value()}])`,
        () => `AfirmarContiene(${pick(random, TEXTS)}, ${pick(random, TEXTS)})`,
        () => `AfirmarContiene(${value()}, ${value()})`,
        () => `${pick(random, ["FallarPrueba", "OmitirPrueba"])}(${value()})`,
        () => `AfirmarIgual("Saldo insuficiente", AfirmarError(Resta, [${pick(random, NUMBERS)}, ${pick(random, NUMBERS)}]))`
    ])();
}

function createValue(random, depth = 2) {
    const kind = random();

    if (kind < 0.3) { return pick(random, NUMBERS); }
    if (kind < 0.6) { return pick(random, TEXTS); }
    if (kind < 0.75 || depth === 0) { return pick(random, OTHERS); }

    return `[${Array.from({ length: Math.floor(random() * 4) }, () => createValue(random, depth - 1)).join(", ")}]`;
}

/** Unas instrucciones con decisiones y ciclos, para medir por dónde se pasa. */
function createBlock(random, depth) {
    return Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
        const inside = () => createBlock(random, depth - 1).map(line => `    ${line}`);
        const variable = `i${depth}`;
        const condition = () => pick(random, [
            "a > 1", "b == NULO", "a", "no b", "a < 2 y b > 0", "a < 2 o Doble(a) > 3", "(a != b)", "Longitud([a]) == 1", "total % 2 == 0"
        ]);

        if (depth === 0 || random() < 0.3) {
            return [pick(random, ["total = total + 1", "x = a", "escribir a", "x = Doble(a)", "Doble(a)", "retornar 7"])];
        }

        return pick(random, [
            () => [`si ${condition()}`, ...inside()],
            () => [`si ${condition()}`, ...inside(), `sino si ${condition()}`, ...inside(), "sino", ...inside()],
            () => [`para ${variable} = 1 hasta ${pick(random, ["2", "Una()", "Doble(1) + 1", "0"])}`, ...inside()],
            () => [`para ${variable} = 3 bajahasta ${pick(random, ["1", "a", "Una()"])} paso ${pick(random, ["1", "2", "Una()"])}`, ...inside()],
            () => [`${variable} = 0`, `mientras ${variable} < 2 ${pick(random, ["", "y a > 0", "o FALSO"])}`, ...inside(), `    ${variable} = ${variable} + 1`]
        ])();
    }).flat();
}
