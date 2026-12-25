import { foldText } from "../text/TextSearch.js";

/**
 * Etiquetas de los comentarios de requisitos. Es la única lista: la usan el
 * lector, los avisos y la ayuda del editor. Se escriben en minúsculas y sin
 * acentos; `title` es el nombre que muestra la ficha.
 *
 * `role` indica dónde se usa cada una:
 *
 *  - `header`: encabezado de la ficha, fuera de las tablas;
 *  - `table`: título y cabecera de una tabla;
 *  - `row`: fila de una tabla;
 *  - `project` y `link`: comentarios aparte, del proyecto y del código.
 */
export const RequirementLabelRole = Object.freeze({
    HEADER: "header",
    TABLE: "table",
    ROW: "row",
    PROJECT: "project",
    LINK: "link"
});

const { HEADER, TABLE, ROW, PROJECT, LINK } = RequirementLabelRole;

/** Cómo se escribe normalmente el valor de una etiqueta; lo usa el autocompletado. */
export const RequirementValueForm = Object.freeze({
    LINE: "line",
    TEXT: "text",
    LIST: "list"
});

const { LINE, TEXT, LIST } = RequirementValueForm;

/**
 * Títulos que propone el autocompletado. Son sólo sugerencias: un título es
 * texto libre, se muestra como se escribe y ninguno tiene un trato especial.
 */
export const SUGGESTED_SECTIONS = Object.freeze(["Gestión", "Especificación", "Trazabilidad", "Verificación"]);

/** Resultados que se sugieren en `#verifica`. */
const VERIFICATION_RESULTS = Object.freeze(["Aprobada", "Fallida"]);

/**
 * `values` son sólo sugerencias: se admite cualquier otro valor.
 *
 * @type {ReadonlyMap<string, {
 *   title: string, role: string, form: string, help: string, repeatable: boolean, values: readonly string[]
 * }>}
 */
export const REQUIREMENT_LABELS = new Map([
    label("id", "Identificador", HEADER, LINE,
        "Identificador del requisito, único en el proyecto: `RF-001` si es funcional o `RNF-001` si no lo es. Obligatorio."),
    label("requisito", "Requisito", HEADER, LINE, "Nombre breve del requisito. Obligatorio."),
    label("descripcion", "Descripción", HEADER, TEXT, "Qué debe cumplir el programa. Obligatoria."),
    label("titulo", "Título", TABLE, LINE,
        "Empieza una tabla con el título que quieras. Sus filas van debajo, con más sangría. Se puede repetir.",
        { repeatable: true, values: SUGGESTED_SECTIONS }),
    label("cabecera", "Cabecera", TABLE, LINE,
        "Los nombres de las dos columnas, separados por dos puntos: `#cabecera Criterio:Resultado`. Va justo debajo de " +
        "`#titulo`. Es opcional: sin ella son `Atributo` y `Valor`.", { repeatable: true }),
    label("version", "Versión", ROW, LINE, "Versión del requisito, por ejemplo `1.0`."),
    label("estado", "Estado", ROW, LINE, "En qué punto está el requisito.", {
        values: ["Propuesto", "Aprobado", "En desarrollo", "Implementado", "Verificado", "Descartado"]
    }),
    label("responsable", "Responsable", ROW, LINE, "Persona o equipo a cargo del requisito."),
    label("prioridad", "Prioridad", ROW, LINE, "Importancia respecto de los demás requisitos.", {
        values: ["Alta", "Media", "Baja"]
    }),
    label("riesgo", "Riesgo", ROW, LINE, "Riesgo de no cumplirlo o de implementarlo mal.", {
        values: ["Alto", "Medio", "Bajo"]
    }),
    label("dificultad", "Dificultad", ROW, LINE, "Esfuerzo que se espera para implementarlo.", {
        values: ["Alta", "Media", "Baja"]
    }),
    label("justificacion", "Justificación", ROW, TEXT, "Por qué hace falta el requisito."),
    label("precondiciones", "Precondiciones", ROW, LIST, "Lo que debe cumplirse antes de ejecutar el código."),
    label("entradas", "Entradas", ROW, LIST, "Los datos que recibe."),
    label("salidas", "Salidas", ROW, LIST, "Los resultados que produce."),
    label("postcondiciones", "Postcondiciones", ROW, LIST, "Lo que debe cumplirse al terminar."),
    label("fuente", "Fuente", ROW, LINE, "De dónde sale el requisito: un enunciado, una persona o un documento."),
    label("dependencias", "Dependencias", ROW, LIST,
        "Identificadores de los requisitos que necesita. Cada uno puede llevar una nota."),
    label("metodo", "Método de verificación", ROW, LINE, "Cómo se comprueba que se cumple.", {
        values: [
            "Prueba unitaria", "Prueba de integración", "Prueba de componente", "Prueba de regresión", "Prueba de humo",
            "Prueba de sistema", "Prueba de extremo a extremo (E2E)", "Prueba de aceptación (UAT)", "Prueba de contrato",
            "Prueba de cordura", "Prueba exploratoria", "Prueba funcional", "Prueba no funcional"
        ]
    }),
    label("criterio", "Criterio", ROW, LINE,
        "Criterio de aceptación. Se puede repetir: se numeran `CA-01`, `CA-02`… en el orden de la ficha.", { repeatable: true }),
    label("extra", "Extra", ROW, LINE,
        "Atributo propio: `#extra Nombre:valor`. Un valor largo o una lista van debajo, con más sangría. Se puede repetir.",
        { repeatable: true }),
    label("proyecto", "Proyecto", PROJECT, LINE,
        "Título del proyecto. La carpeta de este archivo es su raíz: se leen todos sus `.clrs` y los de sus subcarpetas."),
    label("implementa", "Implementa", LINK, LINE,
        "Enlaza el código que sigue con el requisito que cumple. Se escribe una etiqueta por cada identificador.",
        { repeatable: true }),
    label("verifica", "Verifica", LINK, LINE,
        "Enlaza el código que sigue con el requisito que comprueba. Después de dos puntos puedes escribir el resultado: " +
        "`#verifica RF-001:Aprobada`.", { repeatable: true, values: VERIFICATION_RESULTS })
]);

export const REQUIRED_LABELS = Object.freeze(["id", "requisito", "descripcion"]);

/** Las columnas de una tabla sin `#cabecera`. */
export const DEFAULT_COLUMNS = Object.freeze(["Atributo", "Valor"]);

const REQUIREMENT_TYPES = Object.freeze({ RF: "Funcional", RNF: "No funcional" });

/** @param {string} text */
export function capitalize(text) {
    const [first = ""] = text;

    return first.toLocaleUpperCase("es") + text.slice(first.length);
}

/**
 * Interpreta un identificador `RF-001` o `RNF-001`. Devuelve null si no tiene
 * exactamente esa forma.
 *
 * @param {string} text
 * @returns {Readonly<{ text: string, prefix: "RF"|"RNF", number: number, type: string }>|null}
 */
export function parseRequirementId(text) {
    const match = /^(RN?F)-(\d{3})$/u.exec(text);

    return match == null ? null : Object.freeze({
        text,
        prefix: match[1],
        number: Number(match[2]),
        type: REQUIREMENT_TYPES[match[1]]
    });
}

/**
 * La etiqueta que probablemente se quiso escribir: la misma con mayúsculas o
 * acentos, o la más parecida entre `candidates`. null si ninguna se parece.
 *
 * @param {string} name
 * @param {Iterable<string>} [candidates]
 * @returns {string|null}
 */
export function suggestLabel(name, candidates = REQUIREMENT_LABELS.keys()) {
    const written = foldText(name);
    // Una etiqueta corta se parece a demasiadas palabras.
    const limit = written.length >= 6 ? 2 : written.length >= 4 ? 1 : 0;
    let best = null;
    let bestDistance = limit + 1;

    for (const candidate of candidates) {
        const distance = editDistance(written, candidate);

        if (distance < bestDistance) {
            best = candidate;
            bestDistance = distance;
        }
    }

    return best;
}

function label(name, title, role, form, help, { repeatable = false, values = [] } = {}) {
    return [name, Object.freeze({ title, role, form, help, repeatable, values: Object.freeze(values) })];
}

function editDistance(left, right) {
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

    for (let row = 1; row <= left.length; row += 1) {
        const current = [row];

        for (let column = 1; column <= right.length; column += 1) {
            current[column] = Math.min(
                previous[column] + 1,
                current[column - 1] + 1,
                previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1)
            );
        }

        previous = current;
    }

    return previous[right.length];
}

/** Una línea que empieza un apartado de un requisito. */
export function isRequirementMark(line) {
    return line.text.startsWith("#");
}
