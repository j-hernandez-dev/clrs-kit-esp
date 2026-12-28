/**
 * Los errores de la memoria: qué salió mal con un puntero, y qué se puede hacer.
 *
 * Es autocontenida: ver `createMemoryTypes`. Las funciones que empiezan por `require` comprueban algo antes
 * de quejarse; las que empiezan por `reject` se quejan siempre.
 *
 * @param {{
 *   names: Record<string, string>,
 *   values: ReturnType<typeof import("../../language/ValueRules.js").createValueRules>,
 *   describePlace: (place: number|null) => string,
 *   group: (number: number) => string,
 *   Cause: Readonly<Record<"RELEASED"|"ENDED"|"RESIZED"|"MOVED"|"LEFT", string>>,
 *   state: Record<"isPointer"|"isBorrowed"|"startOf"|"lengthOf"|"indexOf"|"fieldOf"|"wholeOf"|"endingOf", (pointer: any) => any>,
 *   requireActive: (pointer: any, name: string|null) => void
 * }} options
 * `Cause`: por qué dejó de servir un puntero. `state`: lo que se sabe de uno; ver `createMemoryManager`.
 * `requireActive`: comprueba su préstamo.
 */
export function createMemoryErrors({ names, values, describePlace, group, Cause, state, requireActive }) {
    const { isPointer, isBorrowed, startOf, lengthOf, indexOf, fieldOf, wholeOf, endingOf } = state;

    function fail(message) { values.fail(message); }

    const countElements = count => count === 1 ? "1 elemento: el 0" : `${count} elementos: del 0 al ${count - 1}`;
    const listNames = items => {
        const quoted = [...items].map(name => `«${name}»`);

        return quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} y ${quoted.at(-1)}`;
    };
    const listFields = ({ fields }) => listNames(fields.keys());

    /** El nombre de lo que apunta, si se escribió uno. */
    const subject = name => name === null ? "El puntero" : `«${name}»`;
    /** Cómo se liberó un bloque: lo pidió el programa o se quedó sin dueño. */
    const describeRelease = ({ isShared }, { cause, place }) => cause !== Cause.ENDED ? `en ${describePlace(place)}`
        : `solo, cuando su ${isShared ? "último dueño" : "dueño"} terminó o recibió otro valor`;
    /** Cuándo dejó un puntero de ser dueño de un bloque compartido, que puede seguir existiendo. */
    const describeLeaving = ({ place }) => place === null ? "cuando terminó o recibió otro valor" : `en ${describePlace(place)}`;

    const adviseWeak = ({ origin: { isWeak } }) => isWeak ? ` «${names.IS_ALIVE}» lo dice antes de usar una referencia débil.` : "";

    /** Por qué un puntero ya no sirve. */
    function explainReleased(pointer, ending, name) {
        const origin = wholeOf(pointer);

        switch (ending.cause) {
            case Cause.RESIZED:
                return `${subject(name)} apunta al bloque de antes de «${names.RESIZE}», en ${describePlace(ending.place)}. ` +
                    "Usa el puntero que devolvió esa llamada.";
            case Cause.MOVED:
                return `${subject(name)} ya no tiene su bloque: se transfirió en ${describePlace(ending.place)}.`;
            case Cause.LEFT:
                return `${subject(name)} dejó de ser dueño de su bloque ${describeLeaving(ending)}.`;
            default:
                return `${subject(name)} apunta a un bloque que se liberó ${describeRelease(origin, ending)}. ` +
                    `Se había reservado en ${describePlace(origin.place)}.`;
        }
    }

    /** Lo mismo, para la función que recibió el puntero. */
    function explainReceived(pointer, ending) {
        const origin = wholeOf(pointer);

        switch (ending.cause) {
            case Cause.RESIZED:
                return `Este bloque es el de antes de «${names.RESIZE}», en ${describePlace(ending.place)}. ` +
                    "Usa el puntero que devolvió esa llamada.";
            case Cause.MOVED:
                return `Este bloque se transfirió en ${describePlace(ending.place)} y ahora tiene otro dueño.`;
            case Cause.LEFT:
                return `Este puntero dejó de ser dueño de su bloque ${describeLeaving(ending)}.`;
            default:
                return `Este bloque ya se liberó ${describeRelease(origin, ending)}. Se había reservado en ${describePlace(origin.place)}.`;
        }
    }

    /** Lo mismo en pocas palabras, para el depurador, o null si el puntero sirve. */
    function describeEnd(pointer) {
        const { loan } = pointer;

        if (loan !== null && loan.isEnded) {
            return `préstamo terminado${loan.endPlace === null ? "" : ` en ${describePlace(loan.endPlace)}`}`;
        }

        const ending = endingOf(pointer);

        switch (ending?.cause) {
            case undefined:
                return null;
            case Cause.RESIZED:
                return `bloque anterior a «${names.RESIZE}», en ${describePlace(ending.place)}`;
            case Cause.MOVED:
                return `transferido en ${describePlace(ending.place)}`;
            case Cause.LEFT:
                return `dejó de ser dueño ${describeLeaving(ending)}`;
            default:
                return `liberado ${describeRelease(wholeOf(pointer), ending)}`;
        }
    }

    function rejectFull(size, name, { inUse, limit }) {
        fail(`No hay memoria para los ${group(size)} bytes que pide «${name}»: ` +
            `el programa ya usa ${group(inUse)}, y puede llegar a ${group(limit)}.`);
    }

    /**
     * Un bloque con propiedad se libera solo, y un puntero suelto a un elemento se quedaría
     * apuntando a él.
     *
     * @param {any} pointer
     * @param {string|null} name la variable, si se sabe
     * @param {string} [instead] lo que se puede escribir en su lugar
     */
    function rejectLoosePointer(pointer, name, instead = `Usa sus índices, como en «${name ?? "datos"}[1]»`) {
        fail(`${name === null ? "Un bloque con propiedad" : `«${name}» ${isBorrowed(pointer) ? "es un préstamo" : pointer.origin.isWeak ? "es una referencia débil" : "tiene la propiedad de su bloque"}, y`} ` +
            `no da punteros a sus elementos, que podrían usarse después de liberarlo. ${instead}.`);
    }

    /** Una variable del programa que apunte a algo que no se ha liberado. */
    function requireTarget(target, name) {
        if (target == null) {
            fail(`«${name}» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]».`);
        }
        requireActive(target, name);

        const ending = endingOf(target);

        if (ending !== null) { fail(explainReleased(target, ending, name) + adviseWeak(target)); }
    }

    function rejectAccess(target, index, name, label) {
        requireTarget(target, name);

        if (!Number.isInteger(index)) {
            fail(typeof index === "number"
                ? `El índice de «${name}» debe ser un número entero, y es ${values.write(index)}.`
                : values.explainIndex(name, index));
        }

        if (indexOf(target) === 0) {
            fail(fieldOf(target) === null
                ? `El índice ${index} está fuera del bloque «${name}», que tiene ${countElements(lengthOf(target))}.`
                : `«${name}» apunta sólo al campo «${fieldOf(target)}»: no llega a los demás.`);
        }
        rejectOutside(target, name, label ?? `${name}[${index}]`);
    }

    /** Un puntero que no está en ningún elemento de su bloque. */
    function rejectOutside(target, name, label) {
        const count = lengthOf(target);
        const index = indexOf(target);

        fail(fieldOf(target) === null
            ? `«${label}» está fuera del bloque, que tiene ${countElements(count)}. ` +
                `«${name}» apunta ${index === count ? "justo después del último" : `a su elemento ${index}`}.`
            : `«${label}» está fuera del campo «${fieldOf(target)}». «${name}» apunta justo después de él.`);
    }

    /** Un elemento de un bloque de estructuras no es un valor que quepa en una variable. */
    function rejectWhole(type, label) {
        // El campo de `*p` es `p.campo`, y el de `**q`, `(*q).campo`.
        const owner = label.replace(/^\*(\*.*)$/u, "($1)").replace(/^\*/u, "");

        fail(`«${label}» es una estructura «${type.name}» entera. Se usa campo a campo, como en «${owner}.${type.parts[0].name}», ` +
            `y se copia con «${names.COPY}».`);
    }

    /** `owner`: lo que va antes del punto, como se escribió; puede ser `(*p)`. */
    function rejectField(target, field, owner) {
        const name = owner.replace(/^\((.*)\)$/u, "$1");

        if (target == null) {
            fail(`«${name}» vale NULO: no apunta a ninguna estructura, y no tiene el campo «${field}».`);
        }
        if (!isPointer(target)) {
            fail(`«${name}» es ${values.describeKind(target)} y no tiene campos: sólo los tiene un puntero a una estructura.`);
        }
        requireTarget(target, name);

        const { type } = target.origin;

        if (type.isPointer) {
            fail(`«${name}» apunta a un puntero, no a una estructura. El campo de aquello a lo que lleva es «(*${owner}).${field}».`);
        }
        if (type.fields === null) {
            fail(`«${name}» apunta a un elemento de «${type.name}», que no tiene campos.`);
        }
        if (!type.fields.has(field)) {
            fail(`«${name}» apunta a una estructura «${type.name}», que no tiene el campo «${field}». Tiene ${listFields(type)}.`);
        }

        rejectOutside(target, name, `${owner}.${field}`);
    }

    /** `owner`: lo que va antes del punto, como en `rejectField`. */
    function rejectMethod(target, method, owner) {
        const name = owner.replace(/^\((.*)\)$/u, "$1");

        if (target == null) {
            fail(`«${name}» vale NULO: no apunta a ninguna estructura, y no se puede llamar a «${method}».`);
        }
        if (!isPointer(target)) {
            fail(`«${name}» es ${values.describeKind(target)} y no tiene métodos: sólo los tiene un puntero a una estructura.`);
        }
        requireTarget(target, name);

        const { type } = target.origin;

        if (type.isPointer) {
            fail(`«${name}» apunta a un puntero, no a una estructura. El método de aquello a lo que lleva es «(*${owner}).${method}()».`);
        }
        if (type.fields === null) {
            fail(`«${name}» apunta a un elemento de «${type.name}», que no tiene métodos.`);
        }
        if (!type.methods.has(method)) {
            fail(`«${name}» apunta a una estructura «${type.name}», que no tiene el método «${method}». ` +
                (type.methods.size === 0 ? "No tiene ninguno." : `Tiene ${listNames(type.methods.keys())}.`));
        }

        rejectOutside(target, name, `${owner}.${method}()`);
    }

    /** Buscar o rellenar con un valor no tiene sentido si cada elemento tiene varios. */
    function requireSimple({ origin: { type } }, name) {
        if (type.fields !== null) {
            fail(`«${name}» trabaja con un solo valor, y cada «${type.name}» tiene ${listFields(type)}. ` +
                "Recorre el bloque y usa el campo que necesites.");
        }
    }

    const describeCount = count => typeof count === "number" ? values.write(count) : values.describeKind(count);

    function requireCount(count, name) {
        if (!Number.isInteger(count) || count < 1) {
            fail(`«${name}» necesita una cantidad entera mayor que cero, y recibió ${describeCount(count)}.`);
        }
    }

    /** Un puntero al comienzo de un bloque sin liberar. */
    function requireBlock(pointer, name) {
        if (!isPointer(pointer)) {
            fail(`«${name}» necesita un puntero, y recibió ${values.describeKind(pointer)}.`);
        }
        requireActive(pointer, null);

        const ending = endingOf(pointer);

        if (ending !== null) { fail(explainReceived(pointer, ending) + adviseWeak(pointer)); }
        if (fieldOf(pointer) !== null) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su campo «${fieldOf(pointer)}».`);
        }
        if (pointer.address !== startOf(pointer)) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su elemento ${indexOf(pointer)}.`);
        }
    }

    function rejectEmpty(target, label, detail = "") {
        fail(`«${label}» no tiene ningún valor todavía.${detail} ${adviseValue(target)}`);
    }

    /** Qué hacer con lo que no tiene valor. Con propiedad no hay una reserva que lo ponga. */
    const adviseValue = ({ origin: { isOwned } }) => isOwned
        ? "Asígnale uno antes de leerlo."
        : `«${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`;

    return {
        countElements,
        describeCount,
        describeRelease,
        describeLeaving,
        describeEnd,
        adviseValue,
        rejectFull,
        rejectLoosePointer,
        rejectAccess,
        rejectWhole,
        rejectField,
        rejectMethod,
        rejectEmpty,
        requireTarget,
        requireSimple,
        requireCount,
        requireBlock
    };
}
