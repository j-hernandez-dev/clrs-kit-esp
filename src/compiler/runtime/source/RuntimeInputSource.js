// Entrada interactiva y reproducibilidad de las pruebas.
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
 * @param {string} programKey
 * @param {{ testing?: boolean }} [options]
 * `testing`: el programa puede preparar su entrada con `clrs.lib.tst`.
 */
export function buildRuntimeInput(programKey, { testing = false } = {}) {
    return `// INPUT

let automatedInputLines_${programKey} = null;
let automatedInputIndex_${programKey} = 0;

function readAutomatedInputLines_${programKey}() {
    if (automatedInputLines_${programKey} == null) {
        const inputFile =
            process.env.CLRS_TEST_INPUT_FILE;

        automatedInputLines_${programKey} =
            typeof inputFile === "string" &&
            inputFile.length > 0
                ? Promise.resolve(
                    readFileSync(
                        inputFile,
                        "utf8"
                    ).split(/\\r\\n|\\r|\\n/u)
                )
                : new Promise((resolve, reject) => {
                    let received = "";

                    input.setEncoding("utf8");
                    input.on("data", chunk => {
                        received += chunk;
                    });
                    input.once("end", () => {
                        resolve(
                            received.split(/\\r\\n|\\r|\\n/u)
                        );
                    });
                    input.once("error", reject);
                });
    }

    return automatedInputLines_${programKey};
}

async function inputData_${programKey}() {
${testing ? `    const prepared = testing_${programKey}.readInput();

    if (prepared != null) {
        return prepared;
    }

` : ""}    const automated = process.env.CLRS_TEST_MODE === "1";

    if (automated) {
        const lines = await readAutomatedInputLines_${programKey}();
        const answer = lines[
            automatedInputIndex_${programKey}
        ] ?? "";

        automatedInputIndex_${programKey} += 1;
        return answer;
    }

    const rl = createInterface({ input, output });
    try {
        return await rl.question("> ");
    } catch (error) {
        if (error?.name === "AbortError" && error?.message === "Aborted with Ctrl+C") {
            error.clrsInputCancelled = true;
        }
        throw error;
    } finally {
        rl.close();
    }
}


`;
}
