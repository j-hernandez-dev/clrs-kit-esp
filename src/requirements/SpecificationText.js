import { foldText } from "../text/TextSearch.js";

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

const REQUIREMENT_ID = /(\bRN?F-\d{3}\b)/u;

/**
 * Separa un texto en tramos para enlazar los requisitos que nombra.
 *
 * @param {string} text
 * @param {{ has: (id: string) => boolean }} known los que se pueden enlazar
 * @returns {{ text: string, isId: boolean }[]}
 */
export function splitRequirementIds(text, known) {
    return text.split(REQUIREMENT_ID)
        .map((part, index) => ({ text: part, isId: index % 2 === 1 && known.has(part) }))
        .filter(part => part.text !== "");
}

/**
 * Si un resultado escrito en `#verifica` es uno de los sugeridos, para darle
 * color. Cualquier otro texto se muestra igual, sin él.
 *
 * @param {string} result
 * @returns {"passed"|"failed"|null}
 */
export function outcomeOf(result) {
    return { aprobada: "passed", fallida: "failed" }[foldText(result)] ?? null;
}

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
