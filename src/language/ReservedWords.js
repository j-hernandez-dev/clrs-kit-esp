const RESERVED_WORDS = new Set([
    "si", "sino", "mientras", "para", "hasta", "bajahasta", "paso", "incluir", "retornar", "escribir", "leer",
    "y", "o", "no", "VERDAD", "FALSO", "NULO"
]);

/** Una palabra del lenguaje: nada puede llamarse así. */
export function isReservedWord(name) {
    return RESERVED_WORDS.has(name);
}
