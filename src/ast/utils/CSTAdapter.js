/** Acceso a los hijos de un nodo del CST de Chevrotain, agrupados por nombre. */
export class CSTAdapter {

    /** @param {any} ctx @param {string} key */
    static get(ctx, key) {
        return ctx?.children?.[key] ?? [];
    }

    /** @param {any} ctx @param {string} key */
    static first(ctx, key) {
        return this.get(ctx, key)[0] ?? null;
    }

    /** @param {any} ctx @param {string} key */
    static has(ctx, key) {
        return this.get(ctx, key).length > 0;
    }

    /** Un token hoja, como `Identifier`. @param {any} ctx @param {string} name */
    static token(ctx, name) {
        return this.first(ctx, name);
    }

    /** @param {any} ctx */
    static children(ctx) {
        return ctx?.children ?? {};
    }
}
