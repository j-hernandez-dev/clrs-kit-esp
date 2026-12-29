import { pick } from "../../test/support/RandomPrograms.js";

const TEXTS = [
    "\"\"", "\"a\"", "\"abc\"", "\"banana\"", "\"árbol\"", "\"Árbol\"", "\"arbol\"", "\"nube\"", "\"  x  \"", "\"3\"", "\" 5 \"", "\"10\"",
    "\"9\"", "\"-2.5e3\"", "\"0x1F\"", "\"Infinity\"", "\"hola mundo\"", "\"😀 emoji\"", "\"a€b\"", "\"É\"", "\"ß\"", "\"ΑΣ ΣΑΣ\"",
    "\"$& $1\"", "\"a\\nb\\t\"", "\"1,2\"", "\"NULO\"", "\"z\"", "\"Z\"", "\"_b\"", "\"-b\"", "\"½\""
];
const NUMBERS = [
    "0", "1", "2", "3", "-1", "-2", "0.5", "2.5", "-0.5", "-2.5", "10", "100", "1e21", "1e-7", "123456789", "-0", "4294967295", "0.1",
    "1e300", "0.49999999999999994", "9007199254740993", "(1 / 0)", "(0 / 0)", "(-1 / 0)", "3.7", "-7"
];
const LISTS = [
    "[]", "[1]", "[1, 2, 3]", "[3, 1, 2]", "[10, 9, 1]", "[\"b\", \"a\", \"C\"]", "[\"10\", 9, \"1\"]", "[[1, 2], [3]]", "[NULO, 2, 1]",
    "[VERDAD, FALSO]", "[\"a\", NULO, 2.5]", "[[]]", "[(0 / 0), 1, -1]", "[\"árbol\", \"arbol\", \"Arbol\", \"arboleda\"]", "conHuecos", "lista"
];
const OTHERS = ["NULO", "VERDAD", "FALSO"];

/**
 * Lo que recibe cada función: un número (`n`), un texto (`t`), un arreglo (`l`), cualquiera de los dos (`s`) o
 * cualquier valor (`v`). No están las que usan archivos ni la que detiene el programa.
 */
const FUNCTIONS = Object.entries({
    Absoluto: "n", Minimo: "nn", Maximo: "nn", Redondear: "n", Piso: "n", RaizCuadrada: "n", RaizCubica: "n", Exponencial: "n",
    LogaritmoN: "n", Logaritmo10: "n", Logaritmo2: "n", Seno: "n", Coseno: "n", Tangente: "n", Arcoseno: "n", Arcocoseno: "n",
    ARadianes: "n", AGrados: "n", PI: "", E: "", Aleatorio: "nn", Promedio: "l", Suma: "l", Mediana: "l", Varianza: "l",
    Longitud: "s", CaracterEn: "tn", Subcadena: "snn", AMayusculas: "t", AMinusculas: "t", Recortar: "t", Reemplazar: "tvv",
    Dividir: "tv", EsCadenaNumerica: "v", EsVacia: "s", EmpiezaCon: "tv", TerminaCon: "tv", Agregar: "lv", Eliminar: "ln",
    Insertar: "lnv", IndiceDe: "sv", Contiene: "sv", Ordenar: "l", Invertir: "l", Copiar: "s", Unir: "lv", EsNumero: "v",
    EsCadena: "v", EsLogico: "v", ANumero: "v", ACadena: "v", ALogico: "v"
});
const named = names => FUNCTIONS.filter(([name]) => names.includes(name));
const GIVES_TEXT = named(["AMayusculas", "AMinusculas", "Recortar", "ACadena", "Reemplazar", "CaracterEn"]);
const GIVES_LIST = named(["Dividir", "Ordenar", "Invertir", "Agregar", "Insertar", "Eliminar"]);
const GIVES_NUMBER = FUNCTIONS.filter(([, parameters]) => /^n+$/u.test(parameters));

/** Cuántas instrucciones lleva cada programa, y cuántas llamadas puede haber una dentro de otra. */
const STATEMENTS = 40;
const DEPTH = 2;
/** Cada cuántos argumentos hay uno de otra clase, que suele detener el programa. */
const WRONG_ONE_IN = 150;

/** Un programa que llama a las funciones de `clrs.lib.std` con valores al azar. */
export function createLibraryProgram(random) {
    const statements = Array.from({ length: STATEMENTS }, () => createStatement(random));

    return `incluir "clrs.lib.std"
Aplicar(f, a, b)
    retornar f(a, b)
Probar()
    lista = [2, "b", "a", 1]
    conHuecos = [5, 3]
    conHuecos[4] = 1
${statements.flat().map(line => `    ${line}`).join("\n")}
Probar()
`;
}

function createStatement(random) {
    const kind = random();

    if (kind < 0.8) { return [`escribir [${call(random, pick(random, FUNCTIONS))}]`]; }
    // Dividir entre el resultado distingue `0` de `-0`.
    if (kind < 0.86) { return [`escribir 1 / ${call(random, pick(random, GIVES_NUMBER))}`]; }
    if (kind < 0.91) { return [`lista = ${value(random, "l", 1)}`, "escribir lista, Longitud(lista)"]; }
    if (kind < 0.95) {
        return [
            `conHuecos = Copiar(${pick(random, ["[]", "[1, 2]", "lista"])})`,
            `conHuecos[${integer(random, 9)}] = ${value(random, "v", 0)}`,
            "escribir conHuecos"
        ];
    }

    const [name, parameters] = pick(random, FUNCTIONS.filter(([, list]) => list.length === 2));

    return [`f = ${name}`, `escribir f, Aplicar(f, ${[...parameters].map(part => value(random, part, 0)).join(", ")})`];
}

function call(random, [name, parameters], depth = DEPTH) {
    return `${name}(${[...parameters].map(kind => value(random, kind, depth)).join(", ")})`;
}

function value(random, kind, depth) {
    if (integer(random, WRONG_ONE_IN) === 0) { return pick(random, [...TEXTS, ...NUMBERS, ...LISTS, ...OTHERS]); }

    const isCall = depth > 0 && random() < 0.25;

    switch (kind) {
        case "n":
            return isCall ? call(random, pick(random, GIVES_NUMBER), depth - 1)
                : random() < 0.3 ? String(integer(random, 2_000_000) / 1000 - 1000)
                    : pick(random, random() < 0.1 ? [...TEXTS, ...OTHERS] : NUMBERS);
        case "t":
            return isCall ? call(random, pick(random, GIVES_TEXT), depth - 1) : pick(random, TEXTS);
        case "l":
            return isCall ? call(random, pick(random, GIVES_LIST), depth - 1)
                : random() < 0.4 ? `[${Array.from({ length: integer(random, 8) }, () => value(random, pick(random, ["n", "n", "t", "v"]), 0)).join(", ")}]`
                    : pick(random, LISTS);
        case "s":
            return value(random, pick(random, ["t", "l"]), depth);
        default:
            return pick(random, pick(random, [TEXTS, NUMBERS, LISTS, OTHERS]));
    }
}

const integer = (random, limit) => Math.floor(random() * limit);
