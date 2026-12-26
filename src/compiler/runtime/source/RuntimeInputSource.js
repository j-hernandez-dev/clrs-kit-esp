// Entrada de la consola, de un archivo o de otro programa, y reproducibilidad de las pruebas.

export function buildRuntimeSeed(programKey) {
    return `function configureDeterministicRandom_${programKey}() {
    if (process.env.CLRS_TEST_MODE !== "1") {
        return;
    }

    const rawSeed = Number.parseInt(
        process.env.CLRS_TEST_SEED ?? "0",
        10
    );
    let randomState = Number.isFinite(rawSeed)
        ? rawSeed >>> 0
        : 0;

    Math.random = () => {
        randomState = (randomState + 0x6D2B79F5) >>> 0;
        let value = randomState;
        value = Math.imul(
            value ^ (value >>> 15),
            value | 1
        );
        value ^= value + Math.imul(
            value ^ (value >>> 7),
            value | 61
        );

        return (
            (value ^ (value >>> 14)) >>> 0
        ) / 4294967296;
    };
}

configureDeterministicRandom_${programKey}();

`;
}

/**
 * `leer` toma una línea. Pueden llegar varias juntas, porque se pegaron en la
 * terminal o porque la entrada es un archivo: las que sobran son de los siguientes,
 * también una sin terminar.
 *
 * @param {string} programKey
 * @param {{ testing?: boolean }} [options]
 * `testing`: el programa puede preparar su entrada con `clrs.lib.tst`.
 */
export function buildRuntimeInput(programKey, { testing = false } = {}) {
    return `// INPUT

const pendingInput_${programKey} = [];
let unfinishedInput_${programKey} = "";
let inputLines_${programKey} = null;

function endOfInput_${programKey}() {
    const error = new Error("El programa pide un valor con «leer», pero la entrada ya terminó.");

    error.name = "CLRSUserError";
    return error;
}

async function readLine_${programKey}() {
${testing ? `    const prepared = testing_${programKey}.readInput();

    if (prepared != null) {
        return prepared;
    }

` : ""}    if (pendingInput_${programKey}.length > 0) {
        return pendingInput_${programKey}.shift();
    }

    if (!input.isTTY) {
        if (process.env.CLRS_TEST_MODE !== "1") { output.write("> "); }

        // Una sola lectura para todo el programa: cada una retiene más de lo que entrega.
        inputLines_${programKey} ??= createInterface({ input, crlfDelay: Infinity })[Symbol.asyncIterator]();
        const { value, done } = await inputLines_${programKey}.next();

        if (done) { throw endOfInput_${programKey}(); }
        return value;
    }

    // Entre dos lecturas la terminal vuelve a su modo normal, y Ctrl+C detiene el programa.
    const rl = createInterface({ input, output });
    // Si se cerró con Ctrl+C, lo dice la propia lectura, un poco después.
    const closed = new Promise((resolve, reject) =>
        rl.once("close", () => setImmediate(() => reject(endOfInput_${programKey}()))));

    rl.on("line", line => pendingInput_${programKey}.push(line));

    try {
        const answer = rl.question("> ");

        if (unfinishedInput_${programKey} !== "") { rl.write(unfinishedInput_${programKey}); }
        return await Promise.race([answer, closed]);
    } catch (error) {
        if (error?.name !== "AbortError") { throw error; }
        // Ctrl+C detiene el programa; Ctrl+D dice que no hay más datos.
        if (error.message !== "Aborted with Ctrl+C") { throw endOfInput_${programKey}(); }
        error.clrsInputCancelled = true;
        throw error;
    } finally {
        unfinishedInput_${programKey} = rl.line ?? "";
        rl.close();
    }
}

/** Lo que se escribió, con su tipo: un número, un valor lógico o una cadena. */
async function readValue_${programKey}() {
    const line = readLine_${programKey}();
    // Mientras la persona escribe, un programa gráfico puede atender otros eventos.
    const text = String(await (runtimeGuiContext_${programKey}?.getStore()?.whileWaiting?.(line) ?? line));
    const word = text.trim();

    if (word !== "" && !Number.isNaN(Number(word))) {
        return Number(word);
    }

    return word === "VERDAD" ? true : word === "FALSO" ? false : text;
}

`;
}
