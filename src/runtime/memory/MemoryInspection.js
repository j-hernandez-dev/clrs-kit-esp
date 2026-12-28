/**
 * La memoria como la enseña el depurador: a qué apunta cada puntero y qué bloques hay.
 *
 * Es autocontenida: ver `createMemoryTypes`. Sólo mira: no comprueba préstamos ni cambia nada.
 *
 * El contenido de cada bloque va aparte, y los punteros dicen cuál es el suyo por su posición en
 * la lista. Así una lista enlazada, o un ciclo, se puede abrir nodo a nodo sin repetirla entera.
 *
 * @typedef {{ name: string, type: string, value: string, target?: number, children?: InspectedVariable[] }} InspectedVariable
 * `target`: en qué posición de `contents` está aquello a lo que apunta. Puede faltar en ella, si ya
 * había demasiado.
 *
 * @param {{
 *   values: { write: (value: unknown) => string },
 *   memory: ReturnType<typeof import("./MemoryManager.js").createMemoryManager>,
 *   describePlace: (place: any) => string,
 *   countBytes: (bytes: number) => string
 * }} options
 */
export function createMemoryInspection({ values, memory, describePlace, countBytes }) {
    /** Los elementos de un bloque, y los bloques de la lista, que se enseñan. */
    const CHILD_LIMIT = 100;
    /** Todo lo que se enseña en una parada: es lo que tarda en llegar al editor. */
    const ITEM_LIMIT = 2000;
    const information = (name, value) => ({ name, type: "información", value });

    /** `Nodo`, `Entero32[5]` o `campo «clave»` */
    const describeShape = ({ whole, name, type, count }) =>
        whole !== null ? `campo «${name}»` : count === 1 ? type.name : `${type.name}[${count}]`;

    /** Qué puede hacer un puntero con su bloque. En la memoria manual no hay nada que decir. */
    function describeRole(pointer) {
        const { block, loan, isWeak } = pointer;

        if (isWeak) { return " (referencia débil)"; }
        if (loan !== null) { return ` (${loan.isMethod ? "en uso por el método" : "préstamo"}, para ${loan.isMutable ? "escribir" : "leer"})`; }

        return !block.isOwned ? "" : block.owners > 1 ? ` (uno de sus ${block.owners} dueños)` : " (dueño)";
    }

    function describeBlock(block) {
        return [
            `${describeShape(block)}, reservado en ${describePlace(block.place)}`,
            ...(block.isShared ? [block.owners === 1 ? "con un dueño" : `con ${block.owners} dueños`] : block.isOwned ? ["con dueño"] : []),
            ...(block.writer !== null ? ["prestado para escribir"] : block.readers > 0 ? ["prestado para leer"] : [])
        ].join(", ");
    }

    const isInside = ({ block, index }) => index >= 0 && index < block.count;

    /** `0x1010 → Nodo`, o por qué ya no lleva a ningún sitio. */
    function describePointer(pointer) {
        const { block, index, address } = pointer;
        const text = `0x${address.toString(16)}`;
        const end = memory.describeEnd(pointer);

        if (end !== null) { return `${text} (${end})`; }

        return isInside(pointer)
            ? `${text} → ${describeShape(block)}${index === 0 ? "" : `, elemento ${index}`}${describeRole(pointer)}`
            : `${text} (${index === block.count ? "justo después de" : "fuera de"} ${describeShape(block)})`;
    }

    /** Una parada: `describe` cada puntero que tengan las variables y, al final, `finish`. */
    function inspect() {
        const targets = [];
        /** Por bloque, la posición de cada elemento desde el que se mira. */
        const known = new Map();

        function targetOf(block, index) {
            const positions = known.get(block) ?? new Map();

            if (!positions.has(index)) { positions.set(index, targets.push({ block, index }) - 1); }
            known.set(block, positions);

            return positions.get(index);
        }

        /** @returns {Omit<InspectedVariable, "name">} */
        const describe = pointer => ({
            type: "puntero",
            value: describePointer(pointer),
            ...(memory.describeEnd(pointer) === null && isInside(pointer) ? { target: targetOf(pointer.block, pointer.index) } : {})
        });

        function describePart(block, position, part) {
            const value = memory.peek(block, position, part);

            return value?.isMemoryPointer === true
                ? describe(value)
                : { type: part.type.name, value: value === undefined ? "sin valor" : values.write(value) };
        }

        const listFields = (block, position) =>
            block.type.parts.map(part => ({ name: part.name, ...describePart(block, position, part) }));

        /** Lo que se escribiría como `p[0]`, `p[1]`…, o `p.campo` si es una sola estructura. */
        function listContent({ block, index }) {
            const { type, count } = block;
            const isStructure = type.fields !== null;
            const rest = count - index;

            if (isStructure && count === 1) { return { indexed: false, items: listFields(block, 0) }; }

            const items = Array.from({ length: Math.min(rest, CHILD_LIMIT) }, (_, step) => ({
                name: String(step),
                ...(isStructure
                    ? { type: "estructura", value: type.name, children: listFields(block, index + step) }
                    : describePart(block, index + step, type.parts[0]))
            }));

            return { indexed: true, items: rest > CHILD_LIMIT ? [...items, information("…", `${rest - CHILD_LIMIT} elementos más`)] : items };
        }

        /** Los bloques, en el orden en que se reservaron. Si son muchos, los últimos. */
        function listBlocks() {
            const blocks = memory.blocks();
            const hidden = Math.max(0, blocks.length - CHILD_LIMIT);

            return [
                ...(hidden > 0 ? [information("…", `${hidden} bloques anteriores`)] : []),
                ...blocks.slice(hidden).map(block => ({
                    name: `0x${block.address.toString(16)}`, type: "bloque", value: describeBlock(block), target: targetOf(block, 0)
                }))
            ];
        }

        /** @returns {{ variables: InspectedVariable[], contents: { indexed: boolean, items: InspectedVariable[] }[] }} */
        function finish() {
            const { inUse, peak } = memory.measure();
            const variables = [information("En uso", countBytes(inUse)), information("Máximo", countBytes(peak)), ...listBlocks()];
            const contents = [];
            let available = ITEM_LIMIT;

            // La lista crece mientras se recorre: lo que contiene un bloque también se puede abrir.
            for (const target of targets) {
                if (available <= 0) { break; }

                const content = listContent(target);

                available -= content.items.reduce((total, { children }) => total + 1 + (children?.length ?? 0), 0);
                contents.push(content);
            }

            return { variables, contents };
        }

        return { describe, finish };
    }

    return { describePointer, inspect };
}
