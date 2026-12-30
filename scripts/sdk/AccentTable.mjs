/**
 * Los caracteres que llevan un acento, y cuál son sin él. Una marca suelta, que se une a la letra anterior, no deja nada.
 *
 * Con ellos CLRS VM sabe si dos textos sólo se distinguen por los acentos. Las sílabas coreanas no están: se separan en letras
 * con un cálculo.
 *
 * @returns {[number, number][]} el código de cada uno y el que le corresponde, o cero
 */
export function buildAccents() {
    const accents = [];

    for (let code = 0; code <= 0x10ffff; code += 1) {
        if ((code >= 0xd800 && code < 0xe000) || (code >= 0xac00 && code < 0xd7a4)) { continue; }

        const character = String.fromCodePoint(code);
        const letters = [...character.normalize("NFD").replace(/\p{M}/gu, "")];

        // Tres letras del kirat rai se separan en varias, y no hacen falta.
        if (letters.length < 2 && letters[0] !== character) { accents.push([code, letters[0]?.codePointAt(0) ?? 0]); }
    }

    return accents;
}

/** Cada pareja como dos diferencias con la anterior, en los bytes que necesiten: la segunda puede ser negativa. */
export function encodeAccents(accents) {
    const bytes = [];
    const write = number => {
        for (let rest = number; ; rest = Math.floor(rest / 128)) {
            bytes.push(rest < 128 ? rest : rest % 128 + 128);
            if (rest < 128) { return; }
        }
    };
    let [lastCode, lastLetter] = [0, 0];

    for (const [code, letter] of accents) {
        const change = letter - lastLetter;

        write(code - lastCode);
        write(change < 0 ? change * -2 - 1 : change * 2);
        [lastCode, lastLetter] = [code, letter];
    }

    return Buffer.from(bytes);
}
