/**
 * Las funciones de `clrs.lib.tst` durante la ejecución.
 *
 * Es autocontenida, como `createTestingValues`: su fuente se incluye en el
 * JavaScript de los programas que usan la biblioteca.
 *
 * Una afirmación que no se cumple detiene el programa con un error que lleva
 * `clrsTest: { status, heading }`; el final del programa, y quien ejecute las
 * pruebas, lo distinguen así de cualquier otro error. Cada función recibe
 * primero la ubicación de su llamada: los argumentos se evalúan antes y la
 * última ubicación registrada puede ser la de otra función.
 *
 * @param {{
 *   names: Record<string, string>,
 *   values: ReturnType<typeof import("./TestingValues.js").createTestingValues>,
 *   describeError: (error: unknown) => string,
 *   isTestProgram?: boolean,
 *   isCancellation?: (error: unknown) => boolean,
 *   recover?: () => void,
 *   protect?: () => () => void
 * }} options
 * `names`: nombres públicos de las funciones.
 * `describeError`: el mensaje que CLRS muestra por un error.
 * `isTestProgram`: lo ejecuta el ejecutor de pruebas y no una persona, así
 * que `leer` nunca espera y lo escrito tiene un límite.
 * `recover`: avisa de que el error recibido ya no detiene el programa.
 * `protect`: antes de llamar a lo que puede fallar; lo que devuelve termina lo que el error dejó a medias.
 */
export function createTestingRuntime({
    names, values, describeError, isTestProgram = false, isCancellation = () => false, recover = () => {},
    protect = () => () => {}
}) {
    const OUTPUT_LIMIT = 1000000;
    const { kindOf, describeKind, describe, functionName, findArgumentProblem, itemAt, findDifference, explain } = values;
    const output = [];
    let prepared = isTestProgram ? { next: 0, lines: [] } : null;
    let written = 0;
    let echo = null;

    function createError(message, location, clrsTest = null) {
        const error = new Error(message);

        error.name = "CLRSUserError";
        if (location != null) { error.location = location; }
        if (clrsTest != null) { error.clrsTest = clrsTest; }

        return error;
    }

    const misuse = (location, message) => createError(message, location);
    const failure = (location, name, lines) =>
        createError(lines.join("\n"), location, { status: "failed", heading: `Falló ${name}` });
    const expectation = (expected, actual) => [`Se esperaba  ${expected}`, `Se obtuvo    ${actual}`];

    function assertEqual(location, [expected, actual]) {
        const difference = findDifference(expected, actual);

        if (difference != null) {
            throw failure(location, names.ASSERT_EQUAL,
                [...expectation(describe(expected), describe(actual)), ...explain(difference)]);
        }
    }

    function assertNotEqual(location, [unexpected, actual]) {
        if (findDifference(unexpected, actual) == null) {
            throw failure(location, names.ASSERT_NOT_EQUAL, [
                `Se esperaba un valor distinto de ${describe(unexpected)}, y se obtuvo ese mismo.`
            ]);
        }
    }

    function assertCondition(location, name, expected, condition) {
        if (condition !== expected) {
            throw failure(location, name, [
                ...expectation(describe(expected), describe(condition)),
                ...(typeof condition === "boolean" || condition == null
                    ? []
                    : [`La condición debe ser un valor lógico, y es ${describeKind(condition)}.`])
            ]);
        }
    }

    function assertClose(location, [expected, actual, tolerance]) {
        const invalid = [["esperado", expected], ["tolerancia", tolerance]]
            .find(([, value]) => typeof value !== "number" || Number.isNaN(value));

        if (invalid != null) {
            throw misuse(location,
                `En ${names.ASSERT_CLOSE}, «${invalid[0]}» debe ser un número, y es ${describeKind(invalid[1])}.` +
                (Array.isArray(invalid[1]) ? " Compara los elementos uno por uno." : ""));
        }
        if (tolerance < 0) {
            throw misuse(location, `En ${names.ASSERT_CLOSE}, «tolerancia» no puede ser negativa, y es ${tolerance}.`);
        }

        const lines = expectation(`${describe(expected)}, con una tolerancia de ${tolerance}`, describe(actual));

        if (typeof actual !== "number") {
            throw failure(location, names.ASSERT_CLOSE, [...lines, `Se esperaba un número y se obtuvo ${describeKind(actual)}.`]);
        }

        const distance = Math.abs(expected - actual);
        // La propia resta pierde decimales: 1.1 - 1 es un poco más que 0.1.
        const margin = 2 * Number.EPSILON * Math.max(Math.abs(expected), Math.abs(actual));

        // Un infinito sólo se aproxima a sí mismo.
        if (expected !== actual && !(distance <= tolerance + (Number.isFinite(margin) ? margin : 0))) {
            const rounded = Number(distance.toPrecision(6));

            throw failure(location, names.ASSERT_CLOSE, [
                ...lines,
                ...(Number.isFinite(distance) ? [`La diferencia es ${rounded === tolerance ? distance : rounded}.`] : [])
            ]);
        }
    }

    function assertContains(location, [element, collection]) {
        const fail = (...hint) => {
            throw failure(location, names.ASSERT_CONTAINS, [
                `Se buscaba  ${describe(element)}`,
                `En          ${describe(collection)}`,
                ...hint
            ]);
        };

        if (typeof collection === "string") {
            if (typeof element !== "string") {
                fail(`En una cadena se busca otra cadena, y se buscaba ${describeKind(element)}.`);
            }
            if (!collection.includes(element)) { fail(); }
            return;
        }
        if (!Array.isArray(collection)) {
            fail("Sólo se puede buscar en un arreglo o en una cadena.");
        }

        let partial = null;
        for (let index = 0; index < collection.length; index += 1) {
            const item = itemAt(collection, index);

            if (findDifference(element, item) == null) {
                return;
            }
            if (typeof element === "string" && typeof item === "string" && item.includes(element)) {
                partial ??= index;
            }
        }
        fail(...(partial == null || element === ""
            ? []
            : [`La posición ${partial} contiene ese texto, pero no es igual: es ${describe(itemAt(collection, partial))}.`]));
    }

    async function assertError(location, [target, parameters]) {
        const example = `${names.ASSERT_ERROR}(Retirar, [100, 500])`;

        if (typeof target !== "function") {
            throw misuse(location,
                `El primer argumento de ${names.ASSERT_ERROR} es el nombre de una función, sin paréntesis: ${example}. ` +
                `Se recibió ${describeKind(target)}.`);
        }
        if (!Array.isArray(parameters)) {
            throw misuse(location,
                `El segundo argumento de ${names.ASSERT_ERROR} es un arreglo con los argumentos de la función, ` +
                `o [] si no recibe ninguno: ${example}.`);
        }

        const problem = findArgumentProblem(target, parameters.length, "en el arreglo");

        // El error no sería de la función, sino de la prueba.
        if (problem !== null) { throw misuse(location, problem); }

        const restore = protect();
        let result;

        try {
            result = await target(...Array.from({ length: parameters.length }, (_, index) => itemAt(parameters, index)));
        } catch (error) {
            // Una afirmación de la función llamada, omitir la prueba o detener
            // el programa no son el error que se espera.
            if (error?.clrsTest != null || error?.clrsInputCancelled === true || isCancellation(error)) {
                throw error;
            }
            recover();
            restore();

            return describeError(error);
        }

        const name = functionName(target);

        throw failure(location, names.ASSERT_ERROR, [
            `Se esperaba un error al llamar a ${name == null ? "la función" : `«${name}»`}, y terminó sin ninguno.`,
            ...(result == null ? [] : [`Devolvió ${describe(result)}.`])
        ]);
    }

    const describeReason = reason => typeof reason === "string" ? reason.trim() : reason == null ? "" : describe(reason);

    function failTest(location, [reason]) {
        throw createError(describeReason(reason) || `Se llamó a ${names.FAIL_TEST} sin un mensaje.`, location,
            { status: "failed", heading: "La prueba falló" });
    }

    function skipTest(location, [reason]) {
        throw createError(describeReason(reason), location, { status: "skipped", heading: "Prueba omitida" });
    }

    /** Las líneas nuevas sustituyen a las que queden de la preparación anterior. */
    function setInput(location, [lines]) {
        if (!Array.isArray(lines)) {
            throw misuse(location,
                `${names.SET_INPUT} recibe un arreglo con una línea por cada dato, como ${names.SET_INPUT}(["Ana", 30]). ` +
                `Se recibió ${describeKind(lines)}.`);
        }

        prepared = {
            next: 0,
            lines: Array.from({ length: lines.length }, (_, index) => {
                const line = itemAt(lines, index);

                if (!["string", "number", "boolean"].includes(kindOf(line))) {
                    throw misuse(location,
                        `La posición ${index} de ${names.SET_INPUT} debe ser una cadena, un número o un valor lógico, y es ${describeKind(line)}.`);
                }
                // Los valores lógicos se leen como se escriben en CLRS.
                return typeof line === "boolean" ? describe(line) : String(line);
            })
        };
    }

    /** La línea que recibe `leer`, o null si no se preparó ninguna entrada. */
    function readInput() {
        if (prepared == null) {
            return null;
        }
        if (prepared.next >= prepared.lines.length) {
            const count = prepared.lines.length;

            throw createError(count === 0
                ? `El programa pidió un dato con «leer», pero ${names.SET_INPUT} no preparó ninguno.`
                : `El programa pidió otro dato con «leer», pero ${names.SET_INPUT} sólo preparó ${count}.`);
        }

        return prepared.lines[prepared.next++];
    }

    return {
        assertEqual,
        assertNotEqual,
        assertTrue: (location, [condition]) => assertCondition(location, names.ASSERT_TRUE, true, condition),
        assertFalse: (location, [condition]) => assertCondition(location, names.ASSERT_FALSE, false, condition),
        assertClose,
        assertContains,
        assertError,
        failTest,
        skipTest,
        setInput,
        getOutput: () => [...output],
        readInput,
        /**
         * Lo que escribió el código de fuera de las funciones no es de la prueba.
         * `onOutput` recibe lo que escriba a partir de aquí.
         */
        startTest(onOutput = null) {
            output.length = 0;
            written = 0;
            echo = onOutput;
        },
        /** Guarda lo que muestra un `escribir`, por líneas. */
        recordOutput(text) {
            written += text.length + 1;
            if (isTestProgram && written > OUTPUT_LIMIT) {
                throw createError("La prueba escribió más de un millón de caracteres. Revisa si hay un ciclo que no termina.",
                    null, { status: "errored" });
            }
            for (const line of text.split(/\r?\n/u)) { output.push(line); }
            echo?.(text);
        }
    };
}
