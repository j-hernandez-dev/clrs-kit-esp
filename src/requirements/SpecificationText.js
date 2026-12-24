/** Textos de la especificación que comparten la ventana y las exportaciones. */

/** La tabla con las funciones que cumplen o comprueban un requisito. */
export const CODE_LINKS = Object.freeze({
    title: "Código relacionado",
    columns: Object.freeze(["Relación", "Código"]),
    relations: Object.freeze([
        Object.freeze({ relation: "implementa", attribute: "Implementación" }),
        Object.freeze({ relation: "verifica", attribute: "Verificación" })
    ])
});

export const NO_ID = "Sin identificador";
export const NO_NAME = "Sin nombre";

/** @param {{ id: string|null, name: string|null }} requirement */
export function titleOf({ id, name }) {
    return `${id ?? NO_ID} · ${name ?? NO_NAME}`;
}

/**
 * Los enlaces de un requisito por relación, sin las que no tiene.
 *
 * @param {readonly import("./RequirementSpecification.js").SpecificationLink[]} links
 */
export function groupLinks(links) {
    return CODE_LINKS.relations
        .map(({ relation, attribute }) => ({ attribute, links: links.filter(link => link.relation === relation) }))
        .filter(group => group.links.length > 0);
}
