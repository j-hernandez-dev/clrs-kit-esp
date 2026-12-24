/** Textos propios de la ventana y del PDF. Los demás están en `src/requirements/SpecificationText.js`. */

/** Por qué no se puede mostrar la especificación. */
export const ERROR_REASONS = Object.freeze({
    closed: "El documento se cerró sin guardarse. Abre un archivo CLRS y pulsa «Requisitos».",
    unreadable: "No se pudo leer el archivo con que se abrió esta ventana: quizá se movió o se borró. " +
        "Abre otro del proyecto y pulsa «Requisitos»."
});

export function countRequirements(requirements, type) {
    return requirements.filter(requirement => requirement.type === type).length;
}

/** Por ejemplo: «3 requisitos», o «3 de 8 requisitos» con filtros. */
export function countAll({ requirements, filtering }) {
    return filtering == null
        ? plural(requirements.length, "requisito", "requisitos")
        : `${requirements.length} de ${plural(filtering.total, "requisito", "requisitos")}`;
}

/** Por ejemplo: «3 requisitos en 2 archivos: 2 funcionales y 1 no funcional». */
export function describeContents(specification) {
    const { requirements, fileCount } = specification;
    const parts = [
        [countRequirements(requirements, "Funcional"), "funcional", "funcionales"],
        [countRequirements(requirements, "No funcional"), "no funcional", "no funcionales"]
    ].filter(([amount]) => amount > 0).map(([amount, one, many]) => plural(amount, one, many));
    const total = `${countAll(specification)} en ${plural(fileCount, "archivo", "archivos")}`;

    return parts.length === 0 ? total : `${total}: ${parts.join(" y ")}`;
}

function plural(amount, one, many) {
    return `${amount} ${amount === 1 ? one : many}`;
}
