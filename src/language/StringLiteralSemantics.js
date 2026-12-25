/**
 * Una cadena termina en su línea; un salto de línea se escribe `\n`. La forma
 * evita alternativas dentro de la repetición: con ellas, una cadena de varios
 * megabytes agota la pila del motor.
 */
export const STRING_LITERAL_PATTERN =
    /"[^"\\\r\n]*(?:\\[^\r\n][^"\\\r\n]*)*"/;

/** Unas comillas sin cierre abarcan el resto de la línea. */
export const UNTERMINATED_STRING_PATTERN =
    /"[^\r\n]*/;

export const LANGUAGE_ESCAPE_CHARACTERS =
    new Set([
        "n",
        "t",
        '"',
        "r",
        "b"
    ]);

const LANGUAGE_ESCAPE_VALUES =
    Object.freeze({
        n: "\n",
        t: "\t",
        '"': '"',
        r: "\r",
        b: "\b"
    });

export function decodeLanguageStringLiteral(value) {
    const source = String(value);
    let result = "";

    for (let index = 0; index < source.length;) {
        if (source[index] !== "\\") {
            result += source[index];
            index += 1;
            continue;
        }

        let runEnd = index;

        while (source[runEnd] === "\\") {
            runEnd += 1;
        }

        const runLength = runEnd - index;
        const escapeCharacter = source[runEnd];

        if (
            runLength === 1 &&
            LANGUAGE_ESCAPE_CHARACTERS
                .has(escapeCharacter)
        ) {
            result +=
                LANGUAGE_ESCAPE_VALUES[
                    escapeCharacter
                ];
            index = runEnd + 1;
            continue;
        }

        result += "\\".repeat(runLength);
        index = runEnd;
    }

    return result;
}
