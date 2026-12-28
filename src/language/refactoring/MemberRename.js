import { LanguageRefactoringError } from "../../errors/LanguageRefactoringError.js";
import { Identifier } from "../../lexer/tokens/Index.js";
import { NameKind } from "../intelligence/SourceReading.js";

/**
 * El cambio de nombre de un campo o de un método. No son símbolos del análisis semántico, porque
 * varias estructuras pueden tener uno que se llame igual: hay que saber a cuál se refiere cada
 * uso. Si no se sabe, no se cambia nada.
 *
 * @typedef {import("../intelligence/SourceReading.js").SourceReading} SourceReading
 * @typedef {import("../intelligence/SourceReading.js").SourceName} SourceName
 */

/**
 * El campo o el método que hay en una posición, o null si ahí no hay ninguno.
 *
 * @param {SourceReading} reading
 * @param {{ line: number, column: number }} position
 * @returns {{ reading: SourceReading, word: import("chevrotain").IToken, member: SourceName }|null}
 */
export function findMember(reading, position) {
    const word = reading.wordAt(position);

    if (word?.tokenType !== Identifier || !reading.isMemberName(word)) { return null; }

    const found = readUse(reading, word);
    const [member] = found.members;

    if (found.members.length === 0) { return null; }
    if (found.members.length > 1 || !found.isCertain) {
        throw LanguageRefactoringError.ambiguousMember(word.image, found.members.map(({ owner }) => owner.name), word.startLine, locationOf(word));
    }
    if (member.owner.file != null) { throw LanguageRefactoringError.foreignSymbol(member.name, member.owner.file, locationOf(word)); }

    return { reading, word, member };
}

/**
 * Dónde está escrito en el documento, contando su declaración.
 *
 * @param {{ reading: SourceReading, member: SourceName }} found
 * @returns {object[]} sus ubicaciones
 */
export function findMemberUses({ reading, member }) {
    return reading.tokens
        .filter(token => token.tokenType === Identifier && token.image === member.name && reading.isMemberName(token))
        .filter(token => {
            const { members, isCertain } = readUse(reading, token);

            if (!members.includes(member)) { return false; }
            if (members.length > 1 || !isCertain) {
                throw LanguageRefactoringError.ambiguousMember(member.name, members.map(({ owner }) => owner.name), token.startLine, locationOf(token));
            }

            return true;
        })
        .map(locationOf);
}

/** El nuevo nombre no puede ser ya de otro campo o método de la estructura. */
export function requireFreeMemberName({ member }, newName, location) {
    const { fields, methods } = member.owner;

    if ([...fields, ...methods].some(({ name }) => name === newName)) { throw LanguageRefactoringError.collision(newName, location); }
}

/**
 * De qué estructuras puede ser lo que se nombra en un sitio.
 *
 * @returns {{ members: SourceName[], isCertain: boolean }}
 */
function readUse(reading, token) {
    const { field, declares } = reading.statementOf(token);
    const declared = field?.token === token ? field : declares?.kind === NameKind.METHOD && declares.token === token ? declares : null;

    if (declared !== null) { return { members: [declared], isCertain: true }; }

    const named = structures => structures
        .flatMap(({ fields, methods }) => reading.hasArguments(token) ? methods : fields)
        .filter(({ name }) => name === token.image);
    const all = named(reading.structures);

    // Con una sola estructura que lo tenga, no puede ser otro.
    if (all.length < 2) { return { members: all, isCertain: true }; }

    const { likely, others } = reading.structuresBefore(reading.dotBefore(token));

    return { members: named([...likely, ...others]), isCertain: others.length === 0 };
}

const locationOf = ({ startLine, startColumn, endLine, endColumn }) => Object.freeze({ startLine, startColumn, endLine, endColumn });
