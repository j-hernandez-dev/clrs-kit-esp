/**
 * El orden alfabético español de cada carácter, sacado del que ya trae Node.js.
 *
 * Dos textos se comparan primero por sus letras; si son iguales, por sus acentos, y si también lo son, por sus mayúsculas.
 * Cada carácter tiene por eso una lista de elementos: una letra (un número desde 0) o un acento (un número negativo), y una
 * forma. Un carácter como «½» tiene varias letras, y uno como «é», una letra y un acento.
 *
 * Los ideogramas y las sílabas coreanas no están: van por su número, y CLRS VM los calcula.
 */
const LANGUAGE = "es";
const full = new Intl.Collator(LANGUAGE);
const byLetter = new Intl.Collator(LANGUAGE, { sensitivity: "base" });
const byAccent = new Intl.Collator(LANGUAGE, { sensitivity: "accent" });

/** Los caracteres que tienen un orden propio en la tabla. */
const RANGES = [
    [0x0000, 0x33ff], [0x4dc0, 0x4dff], [0xa000, 0xabff], [0xd7b0, 0xd7ff], [0xf900, 0xffff], [0x1d400, 0x1d7ff], [0x1f000, 0x1faff]
];
/** Va después de cualquier otra letra. */
const LAST = "\u9fff";
/** Entre un acento y el siguiente se dejan sitios para los que sólo tiene una letra. */
const ACCENT_STEP = 16;
/** La forma mayúscula. Las que van antes, como las letras anchas, son menores. */
const UPPERCASE = 16;

const code = character => character.codePointAt(0);
const isIdeograph = character => /\p{Script=Han}/u.test(character) && !/[\u2e80-\u303f]/u.test(character);

/**
 * @returns {{ characters: string[], elements: Map<string, number[]>, forms: Map<string, number>, letters: number }}
 * `characters`: los de la tabla. Los que no tienen elementos no cuentan al comparar.
 */
export function buildCollation() {
    const characters = listCharacters();
    const counted = characters.filter(character => full.compare(character, "") !== 0);
    const accents = rankAccents(counted.filter(character => byLetter.compare(character, "") === 0));
    const letters = groupLetters(counted.filter(character => byLetter.compare(character, "") !== 0));
    const elements = new Map(accents.ranks.entries().map(([accent, rank]) => [accent, [-rank]]));
    const write = list => list.map(item => item < 0 ? accents.list[-item / ACCENT_STEP - 1] : letters.list[item]).join("");

    addAccents({ letters, accents, elements, write });

    return { characters, elements, forms: rankForms(elements, write), letters: letters.list.length };
}

function listCharacters() {
    const characters = [];

    for (const [first, last] of RANGES) {
        for (let number = first; number <= last; number += 1) {
            const character = String.fromCodePoint(number);

            // Uno que contiene un ideograma, como «㈠», va por su número, igual que ellos.
            if (!/[\p{Cn}\p{Co}\p{Cs}]/u.test(character) && ![...character.normalize("NFKD")].some(isIdeograph)) {
                characters.push(character);
            }
        }
    }

    return characters;
}

function rankAccents(accents) {
    const ranks = new Map();
    const list = [];

    for (const accent of accents.sort((a, b) => byAccent.compare(a, b) || code(a) - code(b))) {
        if (list.length === 0 || byAccent.compare(list.at(-1), accent) !== 0) { list.push(accent); }
        ranks.set(accent, list.length * ACCENT_STEP);
    }

    return { ranks, list };
}

/** Las letras distintas, en orden, y las que lleva cada carácter. */
function groupLetters(characters) {
    const groups = [];
    const compound = [];

    for (const character of characters.sort((a, b) => byLetter.compare(a, b) || code(a) - code(b))) {
        const last = groups.at(-1);

        if (last !== undefined && byLetter.compare(last[0], character) === 0) {
            last.push(character);
        } else if (last !== undefined && byLetter.compare(character, last[0] + LAST) < 0) {
            // Empieza por la letra anterior y sigue con otra.
            compound.push(character);
        } else {
            groups.push([character]);
        }
    }

    const list = groups.map(group => group.sort((a, b) => full.compare(a, b) || code(a) - code(b))[0]);
    const found = new Map(groups.flatMap((group, letter) => group.map(character => [character, [letter]])));

    for (const character of compound) { found.set(character, splitLetters(character, list)); }

    return { list, found };
}

/** Las letras de un carácter que tiene varias: cada una se busca por la mitad. */
function splitLetters(character, list) {
    const letters = [];
    let written = "";

    while (byLetter.compare(character, written) !== 0) {
        let low = 0;
        let high = list.length - 1;

        while (low < high) {
            const middle = Math.ceil((low + high) / 2);

            if (byLetter.compare(written + list[middle], character) <= 0) { low = middle; } else { high = middle - 1; }
        }
        letters.push(low);
        written += list[low];
        if (letters.length > 30) { throw new Error(`No se encontraron las letras de «${character}».`); }
    }

    return letters;
}

/** Completa `elements` con los acentos de cada letra. */
function addAccents({ letters, accents, elements, write }) {
    const own = new Map();
    const composed = [];
    const accented = [];

    for (const [character, list] of letters.found) {
        if (byAccent.compare(character, write(list)) === 0) { elements.set(character, list); } else { accented.push([character, list]); }
    }

    for (const [character, list] of accented) {
        const found = decompose(character, list, elements, write) ?? insertAccent(character, list, accents, write);

        if (found !== null) {
            elements.set(character, found);
        } else if (character.normalize("NFD") !== character) {
            composed.push(character);
        } else {
            const key = list.join();

            own.set(key, [...own.get(key) ?? [], [character, list]]);
        }
    }

    for (const group of own.values()) { addOwnAccents(group, { accents, elements, write }); }
    for (const character of composed) { elements.set(character, [...character.normalize("NFD")].flatMap(part => elements.get(part))); }
}

function decompose(character, letters, elements, write) {
    const parts = [...character.normalize("NFKD")];

    if (parts.join("") === character || parts.some(part => !elements.has(part) && full.compare(part, "") !== 0)) { return null; }

    const list = parts.flatMap(part => elements.get(part) ?? []);

    // «ŀ» sólo cuenta como una letra, aunque se descomponga en dos.
    return list.filter(item => item >= 0).join() === letters.join() && byAccent.compare(character, write(list)) === 0 ? list : null;
}

/** Una letra tachada, por ejemplo, es la letra con el acento que tacha. */
function insertAccent(character, letters, accents, write) {
    for (let index = 1; index <= letters.length; index += 1) {
        for (const rank of accents.ranks.values()) {
            const list = [...letters.slice(0, index), -rank, ...letters.slice(index)];

            if (byAccent.compare(character, write(list)) === 0) { return list; }
        }
    }

    return null;
}

/** Los que se distinguen por un acento que no existe suelto: se les da uno entre los que sí. */
function addOwnAccents(group, { accents, elements, write }) {
    let previous = null;
    let last = 0;

    for (const [character, letters] of group.sort(([a], [b]) => byAccent.compare(a, b))) {
        const insert = (index, accent) => write(letters.slice(0, index)) + accent + write(letters.slice(index));
        // Detrás de qué letra va: con el acento más pequeño en ese sitio, queda antes.
        const place = letters.findIndex((_, index) => byAccent.compare(insert(index + 1, accents.list[0]), character) <= 0) + 1 ||
            letters.length;
        const before = accents.list.findIndex(accent => byAccent.compare(insert(place, accent), character) >= 0);
        const slot = (before < 0 ? accents.list.length : before) * ACCENT_STEP;
        const isSame = previous !== null && byAccent.compare(previous, character) === 0;

        last = isSame ? last : Math.max(last, slot) + 1;
        elements.set(character, letters.toSpliced(place, 0, -last));
        previous = character;
    }
}

/** Dentro de cada letra con sus acentos: primero la minúscula, después sus variantes y la mayúscula. */
function rankForms(elements, write) {
    const forms = new Map();

    for (const group of Map.groupBy(elements.keys(), character => elements.get(character).join()).values()) {
        const list = elements.get(group[0]);
        const isWritten = list.some(item => item >= 0) && list.every(item => item >= 0 || item % ACCENT_STEP === 0);

        group.sort((a, b) => full.compare(a, b) || code(a) - code(b));

        const plain = isWritten ? write(list) : group[0];
        const uppercase = toUppercase(plain);
        const hasUppercase = full.compare(uppercase, plain) > 0;
        let low = 0;
        let high = UPPERCASE;
        let previous = plain;

        for (const character of group) {
            const isSame = full.compare(previous, character) === 0;

            if (full.compare(character, plain) <= 0) {
                forms.set(character, 0);
            } else if (hasUppercase && full.compare(character, uppercase) === 0) {
                forms.set(character, UPPERCASE);
            } else if (hasUppercase && full.compare(character, uppercase) > 0) {
                high += isSame ? 0 : 1;
                forms.set(character, high);
            } else {
                low += isSame ? 0 : 1;
                forms.set(character, low);
            }
            previous = character;
        }
    }

    return forms;
}

function toUppercase(text) {
    return Array.from(text, character => {
        const uppercase = character.toUpperCase();

        return [...uppercase].length === 1 && byLetter.compare(uppercase, character) === 0 && full.compare(uppercase, character) > 0
            ? uppercase
            : character;
    }).join("");
}

/** Marca un elemento que es un acento, y un carácter con varios elementos o con una forma. */
const SPECIAL = 0x8000;

/**
 * La tabla como la lee CLRS VM, en números de dos bytes:
 *
 * - Cuántas letras hay y cuántos grupos de caracteres seguidos.
 * - Los grupos: el primer carácter, en dos números, y cuántos son.
 * - Un número por carácter: 0 si no cuenta, su letra más uno si sólo es eso, o dónde empieza su lista de elementos.
 * - Las listas: cuántos elementos y su forma, y después los elementos.
 */
export function encodeCollation({ characters, elements, forms, letters }) {
    const groups = [];
    const weights = [];
    const lists = [];
    const known = new Map();

    for (const character of characters) {
        const number = code(character);
        const group = groups.at(-1);

        if (group !== undefined && group.first + group.count === number) { group.count += 1; } else { groups.push({ first: number, count: 1 }); }
        weights.push(weigh(elements.get(character) ?? [], forms.get(character) ?? 0));
    }

    function weigh(list, form) {
        if (list.length === 0) { return 0; }
        if (list.length === 1 && list[0] >= 0 && form === 0) { return list[0] + 1; }

        const words = [list.length | form << 8, ...list.map(item => item < 0 ? SPECIAL | -item : item + 1)];
        const key = words.join();

        if (!known.has(key)) {
            known.set(key, lists.length);
            lists.push(...words);
        }

        return SPECIAL | known.get(key);
    }

    if (lists.length > SPECIAL || letters >= SPECIAL) { throw new Error("La tabla no cabe en números de dos bytes."); }

    const words = [letters, groups.length, ...groups.flatMap(({ first, count }) => [first >> 16, first & 0xffff, count]), ...weights, ...lists];
    const bytes = Buffer.alloc(words.length * 2);

    words.forEach((word, index) => bytes.writeUInt16LE(word, index * 2));

    return bytes;
}
