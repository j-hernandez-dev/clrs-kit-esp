import { MemoryFunctionName } from "../../standard-library/LibraryNames.js";

/** Comentarios y cadenas a los que les falta la apertura o el cierre. */
export const spanishUnterminatedMessages = Object.freeze({
    comment:
        "Comentario de bloque sin cerrar: falta «*/» después de «/*».",
    commentEnd:
        "Cierre de comentario «*/» sin apertura: falta «/*» antes.",
    string: text =>
        "Falta cerrar la cadena con comillas dobles en la misma línea." +
        (text.length > 1 && text.endsWith("\\\"")
            ? " «\\\"» pone unas comillas dentro del texto; no cierra la cadena."
            : "")
});

/** Cómo se escribe en CLRS lo que se suele traer de otro lenguaje o del libro. */
const CLRS_EQUIVALENTS = Object.freeze({
    "≤": "<=",
    "≥": ">=",
    "≠": "!=",
    "←": "=",
    "×": "*",
    "÷": "/",
    "−": "-",
    "&": "y",
    "&&": "y",
    "|": "o",
    "||": "o",
    "!": "no",
    "#": "//"
});
const OTHER_QUOTES = /^['`´‘’“”„«»]+$/u;
/** Lo que hay antes de un valor: ahí `&` no une dos condiciones. */
const BEFORE_VALUE = /(?:^|[=(,[+\-<>]|\b(?:escribir|retornar))[ \t]*$/u;
const INVISIBLE = /^[\p{Z}\p{Cc}\p{Cf}]+$/u;

/**
 * Mensajes léxicos destinados al usuario final.
 */
export const spanishLexerErrorMessageProvider = Object.freeze({
    buildUnexpectedCharactersMessage(fullText, startOffset, length) {
        const text = fullText.slice(startOffset, startOffset + length);
        const [first, ...others] = text;

        // Nombrarlo es la única forma de saber cuál es: no se ve en el editor.
        if (INVISIBLE.test(text)) {
            const code = first.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");

            return `Hay un carácter invisible que CLRS no reconoce (U+${code}). Bórralo o cámbialo por un espacio normal.`;
        }

        const subject = others.length === 0
            ? `Carácter no reconocido: «${text}».`
            : `Secuencia no reconocida: «${text}».`;
        const line = fullText.slice(fullText.lastIndexOf("\n", startOffset - 1) + 1, startOffset);

        return subject + (text === "&" && BEFORE_VALUE.test(line) ? explainAddress(fullText.slice(startOffset + 1)) : explain(text));
    },

    /*
     * Este caso representa una configuración inválida del lexer, no un
     * error del código fuente. Se conserva en inglés para desarrollo.
     */
    buildUnableToPopLexerModeMessage(token) {
        return (
            "Unable to pop lexer mode after token " +
            `«${token.image}»: the mode stack is empty.`
        );
    }
});

/** `&datos[1]` o `&x.clave`. */
function explainAddress(rest) {
    const [place = "datos[0]"] = /^\w+(?:\[[^\]\n]*\]|\.\w+)+/u.exec(rest) ?? [];

    return ` La dirección de una posición la da «${MemoryFunctionName.ADDRESS}(${place})».`;
}

function explain(text) {
    if (Object.hasOwn(CLRS_EQUIVALENTS, text)) {
        return ` En CLRS se escribe «${CLRS_EQUIVALENTS[text]}».`;
    }

    if (OTHER_QUOTES.test(text)) {
        return " Las cadenas van entre comillas dobles: \"texto\".";
    }

    return /^\p{L}/u.test(text)
        ? " Los nombres sólo llevan letras sin acento ni «ñ», números y «_»."
        : "";
}
