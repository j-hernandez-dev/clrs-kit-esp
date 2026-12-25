/**
 * Ejecuta las pruebas de un archivo dentro del proceso que lo carga.
 *
 * Es autocontenida, como las demás funciones de esta carpeta: su fuente se
 * copia en el proceso de las pruebas.
 *
 * Cada caso empieza de cero: se carga el programa, se piden los datos a la
 * función `Casos…` y se llama a la prueba con su fila. Antes de cada paso se
 * avisa con `send`, que debe ser síncrono: si un ciclo no termina, quien
 * recibe los avisos sabe en qué prueba quedó.
 *
 * @typedef {{
 *   name: string, casesFunction: string|null, parameterCount: number,
 *   cases: readonly number[]|null, position: number
 * }} PlannedTest
 *   `cases` son las filas elegidas, o null si son todas. `position` es la
 *   primera que falta, dentro de las elegidas.
 *
 * Los avisos, con `test` como índice en el plan:
 *   - `load`: va a cargar el programa.
 *   - `cases`: va a pedir los datos.
 *   - `run`: va a ejecutar un caso; `total` es cuántos se ejecutarán.
 *   - `output`: lo que acaba de escribir la prueba. Sólo al depurar.
 *   - `steps`: los pasos que lleva una prueba que quizá haya que detener.
 *   - `result`: cómo terminó. Con `isWholeTest`, no se pudo ejecutar ninguno de
 *     sus casos.
 *   - `load-failed`: el programa no se puede cargar, así que no hay pruebas.
 *   - `end`: no ejecutará nada más.
 *
 * @param {{
 *   loadProgram: (runTest: (program: any) => Promise<void>) => Promise<any>,
 *   values: ReturnType<typeof import("./TestingValues.js").createTestingValues>,
 *   plan: { tests: readonly PlannedTest[], isSingle: boolean, limitMs: number, isDebugging?: boolean,
 *     measuresCoverage?: boolean, steps?: { available: number, reserved: number }|null },
 *   send: (message: object) => void,
 *   now: () => number,
 *   recorder?: ReturnType<typeof import("./TestStepRecorder.js").createTestStepRecorder>|null
 * }} options
 *   Con `isSingle` se ejecuta un solo caso, para no compartir el proceso.
 *   Con `isDebugging`, el depurador puede detener la prueba en su primera línea.
 *   Pasado `limitMs` no empieza ninguno más, y termina como si no quedaran.
 *   `recorder` guarda los pasos, si se pidieron. De todos los casos se entregan
 *   `steps.available`, y los últimos `steps.reserved` son para los que no pasen.
 */
export async function runTestSession({ loadProgram, values, plan, send, now, recorder = null }) {
    const OUTPUT_LIMIT = 65536;
    // Una prueba que tarda esto puede estar esperando algo que no llegará.
    const PROGRESS_MS = 1000;
    const { describe, describeKind, itemAt } = values;
    let { available, reserved } = plan.steps ?? { available: 0, reserved: 0 };

    const errored = message => ({ status: "errored", message, location: null });

    /** El nombre de una fila: su primer valor, y si se repite, cuál es. */
    function nameRow(rows, index) {
        const nameOf = position => {
            const row = itemAt(rows, position);
            const first = Array.isArray(row) && row.length > 0 ? itemAt(row, 0) : undefined;
            const text = typeof first === "string" ? first.trim() : first === undefined ? "" : describe(first);

            return text === "" ? `posición ${position}` : text;
        };
        const name = nameOf(index);
        let repeated = 1;

        for (let previous = 0; previous < index; previous += 1) {
            if (nameOf(previous) === name) { repeated += 1; }
        }

        return repeated === 1 ? name : `${name} (${repeated})`;
    }

    /** Las filas de una prueba con parámetros, o por qué no se pueden usar. */
    async function readRows({ name, casesFunction }, { functions, describeFailure }) {
        let rows;

        if (functions[casesFunction] == null) {
            return { failure: errored(`«${name}» tiene parámetros, y falta la función «${casesFunction}» que retorna sus casos.`) };
        }

        try {
            rows = await functions[casesFunction]();
        } catch (error) {
            const failure = describeFailure(error);

            return { failure: { ...failure, status: "errored", message: `«${casesFunction}» no pudo dar los casos.${failure.message.includes("\n") ? "\n" : " "}${failure.message}` } };
        }

        if (!Array.isArray(rows)) {
            return { failure: errored(
                `«${casesFunction}» debe retornar un arreglo con una fila por cada caso, y retornó ${describeKind(rows)}.`) };
        }

        return rows.length === 0
            ? { failure: errored(`«${casesFunction}» no retornó ningún caso para «${name}».`) }
            : { rows };
    }

    /** Los pasos de lo que acaba de terminar, o null si no se piden o ya son demasiados. */
    function takeSteps(isCorrect) {
        if (recorder == null || recorder.length > (isCorrect ? available - reserved : available)) {
            return null;
        }
        available -= recorder.length;

        return recorder.read();
    }

    /** Un caso completo. Devuelve cuántos tiene la prueba, o null si no hay que seguir con ella. */
    async function runCase(test, position) {
        const definition = plan.tests[test];
        const { name, casesFunction, parameterCount, cases } = definition;
        let wasLoaded = false;
        let total = null;

        send({ type: "load", test, position });

        const loadFailure = await loadProgram(async program => {
            wasLoaded = true;

            let caseIndex = null;
            let caseName = null;
            let parameters = [];
            let problem = null;

            if (casesFunction != null) {
                send({ type: "cases", test, position });
                const { rows, failure } = await readRows(definition, program);

                if (failure != null) {
                    send({ type: "result", test, position, isWholeTest: true, caseIndex, caseName, durationMs: 0, output: "",
                        ...failure, steps: takeSteps(false) });
                    return;
                }

                caseIndex = cases == null ? position : cases[position];
                total = cases == null ? rows.length : cases.length;

                const row = itemAt(rows, caseIndex);

                if (caseIndex >= rows.length) {
                    caseName = `posición ${caseIndex}`;
                    problem = errored(`«${casesFunction}» ya no retorna este caso: ahora son ${rows.length}.`);
                } else {
                    caseName = nameRow(rows, caseIndex);
                    if (!Array.isArray(row)) {
                        problem = errored(`La posición ${caseIndex} de «${casesFunction}» debe ser una fila con los valores de un caso, y es ${describeKind(row)}.`);
                    } else if (row.length !== parameterCount) {
                        problem = errored(
                            `«${name}» recibe ${parameterCount} ${parameterCount === 1 ? "valor" : "valores"}, y la fila de la ` +
                            `posición ${caseIndex} de «${casesFunction}» tiene ${row.length}: ${describe(row)}.`);
                    } else {
                        parameters = Array.from({ length: row.length }, (_, index) => itemAt(row, index));
                    }
                }
            } else {
                total = 1;
            }

            const identity = { test, position, total, caseIndex, caseName };

            send({ type: "run", ...identity });
            program.testing.startTest(plan.isDebugging ? text => send({ type: "output", text }) : null);
            program.startSteps();
            if (plan.isDebugging) { program.startDebugging(); }

            const startedAt = now();
            let outcome = problem;

            if (outcome == null) {
                try {
                    await program.functions[name](...parameters);
                    await program.settle();
                    outcome = { status: "passed", message: null, location: null };
                } catch (error) {
                    outcome = program.describeFailure(error);
                }
            }

            const output = program.testing.getOutput().join("\n");

            send({
                type: "result",
                ...identity,
                isWholeTest: false,
                durationMs: now() - startedAt,
                ...outcome,
                coverage: plan.measuresCoverage ? program.readCoverage() : null,
                steps: takeSteps(outcome.status === "passed" || outcome.status === "skipped"),
                output: output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}…` : output
            });
        });

        // Lo que falle al cerrar el programa ya no es de la prueba.
        if (!wasLoaded) {
            send({ type: "load-failed", ...loadFailure, steps: takeSteps(false) });
            return { isLoaded: false };
        }

        return { isLoaded: true, total };
    }

    /** Si hay que detener el proceso, sólo se conocen los pasos que ya se enviaron. */
    async function runCaseWithProgress(test, position) {
        if (recorder == null) { return runCase(test, position); }

        const sendProgress = () => send({ type: "steps", test, position, steps: recorder.read() });
        const timer = setTimeout(sendProgress, PROGRESS_MS);

        recorder.notifyWhenFull(sendProgress);

        try {
            return await runCase(test, position);
        } finally {
            clearTimeout(timer);
        }
    }

    const startedAt = now();

    for (let test = 0; test < plan.tests.length; test += 1) {
        for (let { position } = plan.tests[test], total = position + 1; position < total; position += 1) {
            const outcome = await runCaseWithProgress(test, position);

            if (!outcome.isLoaded) { return; }
            if (plan.isSingle || now() - startedAt > plan.limitMs) {
                send({ type: "end" });
                return;
            }
            total = outcome.total ?? 0;
        }
    }
    send({ type: "end" });
}
