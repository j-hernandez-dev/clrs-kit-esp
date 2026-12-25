const BYTE_ORDER_MARK = "\uFEFF";

/**
 * El texto sin la marca invisible con la que algunos programas, como el Bloc de
 * notas, empiezan un archivo UTF-8. El editor tampoco la muestra.
 *
 * @param {string} text
 */
export function removeByteOrderMark(text) {
    return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}
