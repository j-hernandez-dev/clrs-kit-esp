/** Un texto para comparar: sin mayúsculas ni acentos. @param {string} text */
export function foldText(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Indica si un texto tiene todas las palabras escritas en un buscador, en
 * cualquier orden. Sin palabras, coincide con todo.
 *
 * @param {string} text
 * @param {string} query
 */
export function matchesSearch(text, query) {
    const words = foldText(query).split(/\s+/u).filter(Boolean);
    const folded = words.length === 0 ? "" : foldText(text);

    return words.every(word => folded.includes(word));
}
