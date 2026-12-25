// El único error: sin saber cuál es el proyecto no se pueden reunir sus requisitos.
const ERRORS = new Set(["CLRS_REQUIREMENT_PROJECT_CONFLICT"]);

/**
 * Avisos de los comentarios de requisitos. Ninguno impide ejecutar el
 * programa. Cada entrada recibe sus datos y devuelve el mensaje público.
 */
const MESSAGES = Object.freeze({
    CLRS_REQUIREMENT_UNKNOWN_LABEL: ({ name, suggestion }) => suggestion != null
        ? `La etiqueta «#${name}» no existe. ¿Quisiste escribir «#${suggestion}»?`
        : `La etiqueta «#${name}» no existe. Para un título usa «#titulo ${name}»; para un atributo propio, «#extra ${name}:valor».`,
    CLRS_REQUIREMENT_WRONG_SYMBOL: ({ name }) =>
        `Las etiquetas de los requisitos empiezan con «#», no con «@»: «#${name}».`,
    CLRS_REQUIREMENT_UNNAMED_LABEL: () =>
        "Falta el nombre de la etiqueta después de «#».",
    CLRS_REQUIREMENT_LABEL_COLON: ({ name }) =>
        `«#${name}» no lleva dos puntos: basta con un espacio.`,
    CLRS_REQUIREMENT_MISSING_LABEL: ({ name }) =>
        `Al requisito le falta «#${name}».`,
    CLRS_REQUIREMENT_EMPTY_LABEL: ({ name }) =>
        `«#${name}» no tiene contenido.`,
    CLRS_REQUIREMENT_EMPTY_EXTRA: ({ attribute }) =>
        `«${attribute}» no tiene valor. Escríbelo después de dos puntos, «#extra Nombre:valor», o debajo, con más sangría.`,
    CLRS_REQUIREMENT_UNNAMED_EXTRA: () =>
        "Falta el nombre del atributo: «#extra Nombre:valor».",
    CLRS_REQUIREMENT_REPEATED_LABEL: ({ name, line }) =>
        `«#${name}» ya está en la línea ${line}. Para varios valores usa una lista con «-».`,
    CLRS_REQUIREMENT_SECOND_ID: ({ line }) =>
        `Este comentario ya declara un requisito en la línea ${line}. Escribe cada requisito en su propio comentario.`,
    CLRS_REQUIREMENT_INVALID_ID: ({ text }) =>
        `«${text}» no es un identificador válido. Usa RF-001 para un requisito funcional o RNF-001 para uno no funcional, con tres dígitos.`,
    CLRS_REQUIREMENT_SECOND_LINK: ({ name, text }) =>
        `Cada identificador va en su propia etiqueta. Escribe «#${name} ${text}» en otra línea.`,
    CLRS_REQUIREMENT_RESULT_COLON: ({ name, id, text }) => name === "verifica"
        ? `Faltan los dos puntos antes del resultado: «#verifica ${id}:${text}».`
        : `«${text}» no se mostrará: «#${name}» sólo lleva el identificador.`,
    CLRS_REQUIREMENT_RESULT_IN_IMPLEMENTATION: ({ text }) =>
        `«${text}» no se mostrará: el resultado se escribe en «#verifica».`,
    CLRS_REQUIREMENT_SEPARATE_COMMENT: ({ name }) =>
        `«#${name}» va en su propio comentario y aquí no tiene efecto.`,
    CLRS_REQUIREMENT_ONLY_IN_REQUIREMENT: ({ name }) =>
        `«#${name}» sólo se usa en el comentario de un requisito.`,
    CLRS_REQUIREMENT_HEADER_IN_SECTION: ({ name }) =>
        `«#${name}» va fuera de las secciones: se muestra en el encabezado del requisito, no en la tabla.`,
    CLRS_REQUIREMENT_NESTED_SECTION: ({ title }) =>
        `La sección «${title}» está dentro de otra. Quítale sangría para separarla.`,
    CLRS_REQUIREMENT_UNNAMED_SECTION: () =>
        "Falta el título: «#titulo Gestión».",
    CLRS_REQUIREMENT_INVALID_COLUMNS: () =>
        "La cabecera lleva dos nombres separados por dos puntos: «#cabecera Atributo:Valor».",
    CLRS_REQUIREMENT_MISPLACED_COLUMNS: () =>
        "«#cabecera» va una sola vez por tabla, justo debajo de «#titulo» y antes de sus filas.",
    CLRS_REQUIREMENT_INDENTED_MARK: ({ mark, owner }) =>
        `«${mark}» se lee como texto de «${owner}» porque tiene más sangría. Alinéalo con «${owner}» si es otro apartado.`,
    CLRS_REQUIREMENT_LOOSE_TEXT: ({ owner }) => owner == null
        ? "Este texto no pertenece a ninguna etiqueta y no se mostrará."
        : `Este texto queda fuera de «${owner}» y no se mostrará: necesita más sangría que la etiqueta.`,
    CLRS_REQUIREMENT_LINE_COMMENT: ({ name }) =>
        `«#${name}» sólo se reconoce en un comentario de bloque: /* #${name} … */.`,
    // Avisos que dependen de todo el proyecto.
    CLRS_REQUIREMENT_PROJECT_CONFLICT: ({ place }) =>
        `En ${place} se declara otro proyecto para la misma carpeta. Deja un solo «#proyecto» en cada carpeta.`,
    CLRS_REQUIREMENT_DUPLICATE_ID: ({ id, place }) =>
        `«${id}» también está declarado en ${place}. Cada identificador debe ser único.`,
    CLRS_REQUIREMENT_UNKNOWN_ID: ({ id, isDeclared }) => isDeclared
        ? `No hay ningún requisito «${id}» en el proyecto.`
        : `No hay ningún requisito «${id}» en este programa ni en los archivos que incluye. Si está en otro archivo, declara el proyecto con «#proyecto».`,
    CLRS_REQUIREMENT_LINK_WITHOUT_CODE: ({ name }) =>
        `No hay código después de «#${name}». Escríbelo antes de la función o la instrucción que corresponda.`
});

/**
 * @param {keyof typeof MESSAGES} code
 * @param {object} location
 * @param {object} [data]
 * @param {readonly { message: string, location: object }[]} [related] otras ubicaciones que explican el aviso
 */
export function requirementWarning(code, location, data = {}, related = []) {
    return Object.freeze({
        code,
        severity: ERRORS.has(code) ? "error" : "warning",
        message: MESSAGES[code](data),
        location,
        ...(related.length === 0 ? {} : { related: Object.freeze(related.map(Object.freeze)) })
    });
}
