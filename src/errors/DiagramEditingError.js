import { LanguageError } from "./LanguageError.js";
import { ENTRY_FUNCTION_NAME } from "../standard-library/LibraryNames.js";

/** Los campos con el nombre que tienen en los formularios. */
const FIELD_NAMES = Object.freeze({
    target: "Variable",
    expression: "Expresión",
    expressions: "Expresión",
    variables: "Variables",
    condition: "Condición",
    variable: "Variable",
    initialValue: "Inicialización",
    finalValue: "Límite",
    step: "Paso",
    identifier: "Identificador",
    arguments: "Argumentos",
    parameters: "Parámetros",
    fields: "Campos",
    methods: "Métodos"
});

export class DiagramEditingError
    extends LanguageError {

    constructor(
        message,
        options = {}
    ) {
        super(
            message,
            "DiagramEditingError",
            options.location ?? null,
            {
                ...options,
                phase: "diagram",
                code:
                    options.code ??
                    "CLRS_DIAGRAM_EDIT_ERROR",
                audience:
                    options.audience ??
                    "user",
                publicMessage:
                    options.publicMessage ??
                    message,
                technicalMessage:
                    options.technicalMessage ??
                    message
            }
        );
    }

    static invalidIntent(detail = null) {
        return new DiagramEditingError(
            "La solicitud de edición del diagrama no es válida.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_INTENT",
                diagnostics:
                    detail == null
                        ? []
                        : [{ message: detail }]
            }
        );
    }

    static staleDocument() {
        return new DiagramEditingError(
            "El documento cambió desde que se abrió el editor de la figura. Revisa el diagrama e inténtalo nuevamente.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_STALE_DOCUMENT"
            }
        );
    }

    static entityNotFound(location = null) {
        return new DiagramEditingError(
            "La figura ya no corresponde con el documento actual.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_ENTITY_NOT_FOUND",
                location
            }
        );
    }

    static readOnlyProjection(
        location = null
    ) {
        return new DiagramEditingError(
            `La llamada implícita a ${ENTRY_FUNCTION_NAME} es de solo lectura.`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_READ_ONLY",
                location,
                diagnostics: [{
                    message:
                        `Edita la declaración desde el terminal de inicio de ${ENTRY_FUNCTION_NAME}.`
                }]
            }
        );
    }

    static insertionNotFound() {
        return new DiagramEditingError(
            "La conexión ya no representa un punto seguro de inserción en el documento actual.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INSERTION_NOT_FOUND"
            }
        );
    }

    static unsafeScope() {
        return new DiagramEditingError(
            "La inserción requiere un diagrama del documento completo o una selección que comience al inicio de una línea.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_UNSAFE_SCOPE"
            }
        );
    }

    static functionRequiresWholeDocument() {
        return new DiagramEditingError(
            "Para crear una función abre el diagrama del documento completo.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_FUNCTION_SCOPE"
            }
        );
    }

    static nameIsStructure(identifier) {
        return new DiagramEditingError(
            `«${identifier}» es una estructura. La función necesita otro nombre.`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_NAME_IS_STRUCTURE"
            }
        );
    }

    static duplicateStructure(identifier) {
        return new DiagramEditingError(
            `Ya existe una estructura llamada «${identifier}».`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_DUPLICATE_STRUCTURE"
            }
        );
    }

    static structureRequiresWholeDocument() {
        return new DiagramEditingError(
            "Para crear o cambiar una estructura abre el diagrama del documento completo.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_STRUCTURE_SCOPE"
            }
        );
    }

    /** El nombre de una estructura no es un identificador. */
    static invalidStructureName(identifier, location = null) {
        return new DiagramEditingError(
            `«${identifier}» no puede ser el nombre de una estructura: usa letras, números y «_», sin empezar por un número.`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_VALUE",
                location
            }
        );
    }

    static invalidField(line, location = null) {
        return new DiagramEditingError(
            `«${line}» no es un campo. Se escribe su nombre, dos puntos y su tipo, como en «clave: Entero32».`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_VALUE",
                location
            }
        );
    }

    static repeatedField(name, location = null) {
        return new DiagramEditingError(
            `Hay dos campos que se llaman «${name}».`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_VALUE",
                location
            }
        );
    }

    /** Lo que ya explicaba el formulario. */
    static invalidMethodLink(problem, location = null) {
        return new DiagramEditingError(
            problem,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_METHOD_LINK",
                location
            }
        );
    }

    /** `file`: archivo incluido donde ya existe; null si es el documento. */
    static duplicateFunction(identifier, file = null) {
        return new DiagramEditingError(
            file == null
                ? `Ya existe una función llamada «${identifier}».`
                : `Ya existe una función llamada «${identifier}» en ${file}, un archivo incluido.`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_DUPLICATE_FUNCTION"
            }
        );
    }

    /** El archivo elegido no se puede incluir en el documento. */
    static includeNotAllowed(reason, name = "") {
        const messages = {
            unsaved: "Guarda primero el documento: las rutas de los archivos incluidos se calculan desde su carpeta.",
            drive: `«${name}» está en otra unidad. Solo se pueden incluir archivos de la misma unidad que el documento.`,
            self: "Un archivo no puede incluirse a sí mismo.",
            missing: `No se encontró el archivo «${name}».`,
            path: `«${name}» no se puede escribir en una ruta de «incluir». El archivo debe terminar en «.clrs».`,
            library: `«${name}» es una biblioteca de CLRS: no tiene un archivo que abrir.`,
            duplicate: `«${name}» ya está incluido en este documento.`,
            fragment: "Para cambiar las inclusiones, abre el diagrama del documento completo."
        };

        return new DiagramEditingError(messages[reason], {
            code: "CLRS_DIAGRAM_INCLUDE_NOT_ALLOWED"
        });
    }

    static emptyRequiredBlock(
        location = null
    ) {
        return new DiagramEditingError(
            "La figura es la única instrucción de un bloque obligatorio y no puede eliminarse de forma aislada.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_EMPTY_BLOCK",
                location,
                diagnostics: [{
                    message:
                        "Agrega primero otra instrucción al bloque o elimina su estructura contenedora."
                }]
            }
        );
    }

    /** @param {string} field @param {"empty"|"lines"|"length"|"comment"} reason */
    static invalidValue(
        field,
        reason,
        location = null
    ) {
        const problems = {
            empty: "no puede quedar vacío",
            lines: "no admite saltos de línea",
            length: "es demasiado largo",
            comment: "tiene un comentario que dejaría sin efecto lo que va detrás"
        };

        return new DiagramEditingError(
            `El campo «${FIELD_NAMES[field] ?? field}» ${problems[reason]}.`,
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_VALUE",
                location
            }
        );
    }

    static invalidResult(
        errors,
        location = null
    ) {
        return new DiagramEditingError(
            "El cambio produciría código CLRS inválido y no fue aplicado.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_INVALID_RESULT",
                location,
                diagnostics:
                    (errors ?? []).map(error => ({
                        code: error?.code ?? null,
                        message:
                            error?.publicMessage ??
                            error?.message ??
                            "El código resultante no es válido.",
                        location:
                            error?.location ?? null
                    }))
            }
        );
    }

    /** El texto escrito en un campo declaró, quitó o cambió otra función. */
    static scopeChanged(location = null) {
        return DiagramEditingError.invalidResult([{
            code: "CLRS_DIAGRAM_EDIT_SCOPE_CHANGED",
            publicMessage: "La edición cambiaría la declaración o el ámbito de una función."
        }], location);
    }

    static applyFailed(cause = null) {
        return new DiagramEditingError(
            "VS Code no pudo aplicar la edición al documento.",
            {
                code:
                    "CLRS_DIAGRAM_EDIT_APPLY_FAILED",
                cause,
                audience: "developer",
                publicMessage:
                    "No fue posible aplicar el cambio al documento. Inténtalo nuevamente."
            }
        );
    }
}
