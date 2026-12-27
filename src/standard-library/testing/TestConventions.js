/**
 * Las convenciones de `clrs.lib.tst`: cómo se llaman los archivos, las pruebas
 * y las funciones que les dan datos. Es el único lugar que las define.
 */

/** Cómo termina el nombre de un archivo de pruebas. */
export const TEST_FILE_SUFFIX = ".prueba.clrs";

/** Cómo empieza el nombre de una prueba, y el de la función que le da sus casos. */
export const TEST_PREFIX = "Probar";
export const CASES_PREFIX = "Casos";
// Después del prefijo empieza otra palabra: «Probarla» no es una prueba.
const TEST_NAME = new RegExp(`^${TEST_PREFIX}(?=[A-Z0-9])`, "u");
const CASES_NAME = new RegExp(`^${CASES_PREFIX}(?=[A-Z0-9])`, "u");
export const NO_TESTS_MESSAGE = `Este archivo no tiene pruebas. Cada una es una función cuyo nombre empieza con «${TEST_PREFIX}» ` +
    `seguido de una mayúscula o un número, como «${TEST_PREFIX}Ordenar».`;

// Las palabras de una sola letra que unen a otras: «MenorOIgual».
const LINKING_LETTER = /^[AEOUY]$/u;

/** @param {string|null|undefined} path ruta o nombre; un documento sin guardar no tiene */
export function isTestFile(path) {
    return typeof path === "string" && path.endsWith(TEST_FILE_SUFFIX);
}

/** @param {string} name */
export function isTestFunction(name) {
    return TEST_NAME.test(name);
}

/** @param {string} name */
export function isCasesFunction(name) {
    return CASES_NAME.test(name);
}

/** `ProbarOrdenar` → `CasosOrdenar` */
export function casesFunctionOf(testName) {
    return testName.replace(TEST_NAME, CASES_PREFIX);
}

/** `CasosOrdenar` → `ProbarOrdenar` */
export function testFunctionOf(casesName) {
    return casesName.replace(CASES_NAME, TEST_PREFIX);
}

/**
 * El nombre de una prueba como se lee en los resultados:
 * `ProbarConRepetidos` → «Con repetidos». Las siglas conservan sus mayúsculas.
 *
 * @param {string} testName
 */
export function describeTestName(testName) {
    const words = testName.replace(TEST_NAME, "").match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/gu) ?? [];

    return words
        .map((word, index) => {
            const isLinking = LINKING_LETTER.test(word) && index < words.length - 1;
            const isAcronym = !isLinking && word === word.toUpperCase();

            return index === 0 || isAcronym ? word : word.toLowerCase();
        })
        .join(" ");
}
