/**
 * La lista de los bloques: dónde está cada uno, cómo se reservó, quién lo tiene y cómo terminó.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Un programa puede tener millones de bloques de pocos bytes. Por eso no son objetos: cada uno es
 * una ficha de 24 bytes en una página de números, y lo que comparten todos los que se reservan en la
 * misma línea está una sola vez, en su `Origin`.
 *
 * Una ficha se vuelve a usar cuando su bloque terminó y ya no lleva a ella ningún puntero guardado en
 * la memoria. Los de las variables no la retienen: recuerdan también el número de su reserva, que no
 * se repite, y así se nota que la ficha es ya de otro bloque.
 *
 * Un lugar del programa (`place`) es un número o null; aquí sólo se guarda y se compara.
 */
export function createMemoryBlocks() {
    const PAGE_BITS = 15;
    const PAGE = 2 ** PAGE_BITS;
    const PAGE_MASK = PAGE - 1;

    // Lo que hay en cada posición de una ficha.
    /** El número de su reserva, o 0 si el bloque terminó o la ficha está libre. */
    const SERIAL = 0;
    /** Dónde empieza. Si terminó, el número que tuvo su reserva; si está libre, la siguiente ficha libre. */
    const ADDRESS = 1;
    /** Los bytes que se pidieron. */
    const SIZE = 2;
    /** El número de su origen y, en los últimos bits, sus marcas. */
    const ORIGIN = 3;
    /**
     * Quién lo tiene: la ficha de otro bloque, -1 si es una variable o 0 si nadie. Uno compartido, cuántos
     * dueños tiene, en negativo. Mientras tiene algo prestado, esto pasa a su `Use` y aquí está cuál es.
     */
    const HOLDER = 4;
    /** Cuántos punteros guardados en la memoria llevan a él. */
    const LINKS = 5;
    const WORDS = 6;
    /** Las fichas que caben en una página terminan aquí. */
    const PAGE_END = PAGE - PAGE % WORDS;

    // Las marcas.
    /** Alguno de sus punteros fue dueño de otro bloque. */
    const OWNS = 1;
    /** Guardó algún puntero que no es NULO. */
    const POINTS = 2;
    /** Tiene algo prestado o en uso por un método. */
    const LENT = 4;
    const MARK_BITS = 3;

    const pages = [];
    /** De cada página: su primera ficha libre, o -1; la primera que no se ha usado nunca, y cuántas están ocupadas. */
    const free = [];
    const unused = [];
    const taken = [];
    /** Las páginas donde quedan fichas. Se usa la última. */
    const available = [];
    /** La página vacía que se guarda, para no pedir otra enseguida. */
    let spare = 0;
    /** Lo que se ve en lugar de una página que se devolvió: ningún bloque. */
    let noPage = null;
    let serial = 0;
    /** Cuántos bloques no han terminado. */
    let alive = 0;

    // La ficha 0 no se usa: es NULO, o nadie.
    const firstOf = number => number === 0 ? WORDS : 0;
    const isFull = number => free[number] < 0 && unused[number] === PAGE_END;

    function takeRecord() {
        if (available.length === 0) {
            available.push(pages.length);
            unused.push(firstOf(pages.length));
            free.push(-1);
            taken.push(0);
            pages.push(new Int32Array(PAGE));
        }

        const number = available[available.length - 1];

        if (pages[number] === noPage) { pages[number] = new Int32Array(PAGE); }

        let at = free[number];

        if (at >= 0) {
            free[number] = pages[number][at + ADDRESS];
        } else {
            at = unused[number];
            unused[number] = at + WORDS;
        }
        taken[number] += 1;
        if (isFull(number)) { available.pop(); }

        return (number << PAGE_BITS) | at;
    }

    function freeRecord(id) {
        const number = id >>> PAGE_BITS;
        const at = id & PAGE_MASK;

        if (isFull(number)) { available.push(number); }
        pages[number][at + ADDRESS] = free[number];
        free[number] = at;
        taken[number] -= 1;

        if (taken[number] === 0) {
            if (spare !== number && taken[spare] === 0) { closePage(spare); }
            spare = number;
        }
    }

    /** Una página vacía vuelve al sistema, sin esperar al recolector de JavaScript. */
    function closePage(number) {
        pages[number].buffer.transfer(0);
        pages[number] = noPage ??= new Int32Array(PAGE);
        free[number] = -1;
        unused[number] = firstOf(number);
    }

    /** Lo prestado de los bloques que tienen algo: ver `createMemoryLoans`. */
    const uses = [];
    const freeUses = [];

    const get = (id, word) => pages[id >>> PAGE_BITS][(id & PAGE_MASK) + word];
    const set = (id, word, value) => { pages[id >>> PAGE_BITS][(id & PAGE_MASK) + word] = value; };

    // --- Cómo se reservaron ---------------------------------------------------------

    /** Lo que comparten los bloques que se reservan igual y en la misma línea. */
    class Origin {
        constructor(index, type, place, alignment, isOwned, isShared, strong = null) {
            this.index = index;
            this.type = type;
            this.size = type.size;
            this.format = type.format;
            /** Los campos de una estructura, por orden, o ninguno si es un tipo simple. */
            this.fields = type.fields === null ? [] : type.parts.map(({ name, type: part, offset }) => ({ name, offset, format: part.format, type: part }));
            /** En qué bytes de cada elemento hay un puntero, y lo que mide la parte más pequeña. */
            this.pointers = type.parts.filter(({ type: { isPointer } }) => isPointer).map(({ offset }) => offset);
            this.unit = Math.min(...type.parts.map(({ type: { size: partSize } }) => partSize));
            this.place = place;
            this.alignment = alignment;
            this.isOwned = isOwned;
            this.isShared = isShared;
            this.isWeak = strong !== null;
            /** Un puntero suyo es dueño del bloque, si no llegó con un préstamo. */
            this.isOwner = isOwned && !this.isWeak;
            // Las referencias débiles de un bloque compartido tienen otro origen igual, que sabe cuál es éste.
            this.strong = strong ?? this;
            this.weak = isShared && !this.isWeak ? new Origin(index, type, place, alignment, isOwned, isShared, this) : null;
        }

        is(type, place, alignment, isOwned, isShared) {
            return this.place === place && this.type === type && this.alignment === alignment &&
                this.isOwned === isOwned && this.isShared === isShared;
        }
    }

    const origins = [];
    const originsByPlace = new Map();
    let lastOrigin = null;

    function originOf(type, place, alignment, isOwned, isShared) {
        // En un bucle suele ser siempre el mismo.
        if (lastOrigin === null || !lastOrigin.is(type, place, alignment, isOwned, isShared)) {
            lastOrigin = originsByPlace.get(place)?.find(origin => origin.is(type, place, alignment, isOwned, isShared)) ?? null;
            if (lastOrigin === null) {
                lastOrigin = new Origin(origins.length, type, place, alignment, isOwned, isShared);
                origins.push(lastOrigin);
                originsByPlace.set(place, [...originsByPlace.get(place) ?? [], lastOrigin]);
            }
        }

        return lastOrigin;
    }

    const originAt = id => origins[pages[id >>> PAGE_BITS][(id & PAGE_MASK) + ORIGIN] >> MARK_BITS];
    const hasMark = (id, mark) => (get(id, ORIGIN) & mark) !== 0;
    const setMark = (id, mark, isSet) => { set(id, ORIGIN, isSet ? get(id, ORIGIN) | mark : get(id, ORIGIN) & ~mark); };

    // --- Quién los tiene ------------------------------------------------------------

    const useOf = id => hasMark(id, LENT) ? uses[get(id, HOLDER)] : null;

    function holderOf(id) {
        const holder = get(id, HOLDER);

        return hasMark(id, LENT) ? uses[holder].holder : holder;
    }

    function setHolder(id, holder) {
        if (hasMark(id, LENT)) { useOf(id).holder = holder; } else { set(id, HOLDER, holder); }
    }

    /** Un bloque empieza a tener algo prestado. */
    function startUse(id) {
        const position = freeUses.pop() ?? uses.length;

        uses[position] = { readers: 0, writer: null, methods: 0, holder: get(id, HOLDER) };
        set(id, HOLDER, position);
        setMark(id, LENT, true);

        return uses[position];
    }

    /** Ya no lo tiene. */
    function endUse(id) {
        const position = get(id, HOLDER);

        set(id, HOLDER, uses[position].holder);
        setMark(id, LENT, false);
        uses[position] = null;
        freeUses.push(position);
    }

    // --- Cómo terminaron -----------------------------------------------------------

    /** Las reservas de cada grupo. Un programa puede hacer muchas más que los bloques que tiene a la vez. */
    const GROUP_BITS = 12;
    const GROUP = 2 ** GROUP_BITS;

    /** Los finales de un grupo de reservas que no terminaron todas igual: cuál de ellos, con los bits justos. */
    class MixedEndings {
        constructor(ending) {
            this.endings = [ending];
            this.bits = 1;
            this.codes = new Uint32Array(GROUP / 32);
        }

        get(at) { return this.endings[this.read(at)]; }

        set(at, ending) {
            let code = this.endings.indexOf(ending);

            if (code < 0) { code = this.endings.push(ending) - 1; }
            if (code === 1 << this.bits) { this.widen(); }
            this.write(at, code);
        }

        read(at) {
            const bit = at * this.bits;

            return (this.codes[bit >>> 5] >>> (bit & 31)) & ((1 << this.bits) - 1);
        }

        write(at, code) {
            const bit = at * this.bits;
            const mask = ((1 << this.bits) - 1) << (bit & 31);

            this.codes[bit >>> 5] = (this.codes[bit >>> 5] & ~mask) | (code << (bit & 31));
        }

        /** El doble de bits para cada una: con 1, 2, 4, 8 o 16, ninguna queda entre dos números. */
        widen() {
            const codes = Array.from({ length: GROUP }, (_, at) => this.read(at));

            this.bits *= 2;
            this.codes = new Uint32Array(this.codes.length * 2);
            codes.forEach((code, at) => { this.write(at, code); });
        }
    }

    /** Cada final distinto: por qué y dónde. Un programa tiene pocos. */
    const endings = [];
    const endingsByPlace = new Map();
    let lastEnding = null;
    /**
     * Por grupo de reservas, el final que tuvieron. Mientras es el mismo para todas basta con su
     * número, y es lo normal. De las que no han terminado no se pregunta: están en su ficha.
     */
    const history = [];

    /** El número de un final. */
    function findEnding(cause, place) {
        if (lastEnding === null || lastEnding.cause !== cause || lastEnding.place !== place) {
            lastEnding = endingsByPlace.get(place)?.find(ending => ending.cause === cause) ?? null;
            if (lastEnding === null) {
                lastEnding = { index: endings.length, cause, place };
                endings.push(lastEnding);
                endingsByPlace.set(place, [...endingsByPlace.get(place) ?? [], lastEnding]);
            }
        }

        return lastEnding.index;
    }

    function recordEnding(number, ending) {
        const index = number >>> GROUP_BITS;
        const known = history[index];

        if (known === ending) { return; }
        if (known === undefined || known === null) {
            while (history.length <= index) { history.push(null); }
            history[index] = ending;
        } else {
            if (typeof known === "number") { history[index] = new MixedEndings(known); }
            history[index].set(number & (GROUP - 1), ending);
        }
    }

    // --- Bloques -------------------------------------------------------------------

    /** @returns {number} su ficha */
    function add(origin, address, count) {
        const id = takeRecord();
        const page = pages[id >>> PAGE_BITS];
        const at = id & PAGE_MASK;

        // Da la vuelta tras cuatro mil millones de reservas. El 0 no es de ninguna.
        serial = (serial + 1) | 0 || 1;
        page[at + SERIAL] = serial;
        page[at + ADDRESS] = address;
        page[at + SIZE] = count * origin.size;
        page[at + ORIGIN] = origin.index << MARK_BITS;
        page[at + HOLDER] = origin.isShared ? -1 : 0;
        page[at + LINKS] = 0;
        alive += 1;

        return id;
    }

    function end(id, ending) {
        const number = get(id, SERIAL);

        recordEnding(number, ending);
        set(id, SERIAL, 0);
        alive -= 1;
        // Los punteros guardados que llevan a él tienen que poder decir de cuál eran.
        if (get(id, LINKS) === 0) { freeRecord(id); } else { set(id, ADDRESS, number); }
    }

    /** Un puntero más, o menos, guardado en la memoria. */
    const link = id => { set(id, LINKS, get(id, LINKS) + 1); };

    function unlink(id) {
        const links = get(id, LINKS) - 1;

        set(id, LINKS, links);
        if (links === 0 && get(id, SERIAL) === 0) { freeRecord(id); }
    }

    /** Pasa por todos los que no han terminado, de las últimas fichas a las primeras. */
    function forEach(visit) {
        for (let number = pages.length - 1; number >= 0; number -= 1) {
            for (let at = unused[number] - WORDS; at >= firstOf(number); at -= WORDS) {
                if (pages[number][at + SERIAL] !== 0) { visit((number << PAGE_BITS) | at); }
            }
        }
    }

    /** Los últimos que se reservaron, por orden. */
    function findNewest(limit) {
        /** Del más nuevo al más antiguo. */
        const newest = [];

        // Como las fichas suelen ir por orden, los primeros que se ven ya son casi siempre los buenos.
        forEach(id => {
            const isNewer = other => ((get(id, SERIAL) - get(other, SERIAL)) | 0) > 0;

            if (newest.length === limit && !isNewer(newest[limit - 1])) { return; }

            let at = newest.length;

            while (at > 0 && isNewer(newest[at - 1])) { at -= 1; }
            newest.splice(at, 0, id);
            if (newest.length > limit) { newest.pop(); }
        });

        return newest.reverse();
    }

    return {
        originOf,
        findEnding,
        add,
        end,
        link,
        unlink,
        forEach,
        findNewest,
        /** Cuántos no han terminado. */
        count: () => alive,
        /** Si la ficha sigue siendo del bloque de esa reserva, que no ha terminado. */
        isCurrent: (id, number) => pages[id >>> PAGE_BITS][id & PAGE_MASK] === number,
        /** Lo mismo, y además una dirección es de ese bloque. */
        contains(id, number, address) {
            const page = pages[id >>> PAGE_BITS];
            const at = id & PAGE_MASK;
            const offset = address - page[at + ADDRESS];

            return page[at + SERIAL] === number && offset >= 0 && offset < page[at + SIZE];
        },
        isAlive: id => get(id, SERIAL) !== 0,
        /** El número de su reserva, también si terminó. */
        serialOf(id) {
            const page = pages[id >>> PAGE_BITS];
            const at = id & PAGE_MASK;

            return page[at + SERIAL] || page[at + ADDRESS];
        },
        /** Cómo terminó una reserva: `{ cause, place }`. */
        endingOf(number) {
            const known = history[number >>> GROUP_BITS];

            return endings[typeof known === "number" ? known : known.get(number & (GROUP - 1))];
        },
        originAt,
        addressOf: id => get(id, ADDRESS),
        sizeOf: id => get(id, SIZE),
        /** Cuántos elementos tiene. */
        countOf: id => get(id, SIZE) / originAt(id).size,
        /** Mayor que 0 si es la ficha de otro bloque; los compartidos no están dentro de ninguno. */
        holderOf,
        setHolder,
        /** Los dueños de uno compartido. */
        ownersOf: id => -holderOf(id),
        /** @returns {number} cuántos dueños le quedan */
        changeOwners(id, amount) {
            setHolder(id, holderOf(id) - amount);

            return -holderOf(id);
        },
        useOf,
        startUse,
        endUse,
        owns: id => hasMark(id, OWNS),
        setOwns: id => { setMark(id, OWNS, true); },
        points: id => hasMark(id, POINTS),
        setPoints: id => { setMark(id, POINTS, true); }
    };
}
