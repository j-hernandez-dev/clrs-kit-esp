/**
 * Una estructura: sus campos en el orden en que se escribieron, como los coloca C.
 *
 * Cada campo empieza en un múltiplo de su alineación, y la estructura ocupa un múltiplo
 * de la mayor, para que en un bloque con varias todas queden bien colocadas. Los bytes
 * que sobran entre ellos no se usan.
 *
 * El editor y el programa la miden igual. La función es autocontenida, como
 * `createValueRules`: su fuente se incluye en el JavaScript generado.
 *
 * @template {{ size: number, alignment: number }} T
 * @param {string} name
 * @param {ReadonlyArray<readonly [name: string, type: T]>} fields al menos uno
 * @param {Readonly<Record<string, Function>>} [methods] sus métodos, que reciben primero `este`
 * @returns el tipo de sus bloques: ver `MemoryType`. No tiene `format` ni `explain`,
 * porque se usa campo a campo
 */
export function createStructureType(name, fields, methods = {}) {
    const roundUp = (size, multiple) => Math.ceil(size / multiple) * multiple;
    let end = 0;
    const parts = fields.map(([fieldName, type]) => {
        const offset = roundUp(end, type.alignment);

        end = offset + type.size;

        return Object.freeze({ name: fieldName, type, offset });
    });
    const alignment = Math.max(...parts.map(({ type }) => type.alignment));

    return Object.freeze({
        name, size: roundUp(end, alignment), alignment, isPointer: false, format: null,
        fields: new Map(parts.map(part => [part.name, part])),
        parts: Object.freeze(parts),
        methods: new Map(Object.entries(methods))
    });
}
