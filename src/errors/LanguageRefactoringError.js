import {
    ApplicationError
} from "./ApplicationError.js";

/**
 * Error esperado al validar una refactorización solicitada por el usuario.
 */
export class LanguageRefactoringError extends ApplicationError {

    constructor(
        message,
        options = {}
    ) {
        super(message, {
            ...options,
            code:
                options.code ??
                "CLRS_REFACTORING_ERROR"
        });

        this.name =
            "LanguageRefactoringError";
    }

    static invalidDocument() {
        return new LanguageRefactoringError(
            "Corrige los errores del documento antes de realizar el renombrado.",
            {
                code:
                    "CLRS_RENAME_INVALID_DOCUMENT"
            }
        );
    }

    static symbolRequired(location = null) {
        return new LanguageRefactoringError(
            "No hay un símbolo que pueda renombrarse en esta posición.",
            {
                code:
                    "CLRS_RENAME_SYMBOL_REQUIRED",
                location
            }
        );
    }

    /** Un campo o un método que tienen varias estructuras. `line`: donde no se sabe de cuál es. */
    static ambiguousMember(name, structures, line, location = null) {
        const quoted = structures.map(structure => `«${structure}»`);

        return new LanguageRefactoringError(
            `No se puede renombrar «${name}»: en la línea ${line} no se sabe si es de ` +
            `${quoted.slice(0, -1).join(", ")} o de ${quoted.at(-1)}.`,
            {
                code:
                    "CLRS_RENAME_AMBIGUOUS_MEMBER",
                location
            }
        );
    }

    static builtin(name, location = null) {
        return new LanguageRefactoringError(
            `El símbolo predefinido «${name}» no puede renombrarse.`,
            {
                code:
                    "CLRS_RENAME_BUILTIN",
                location
            }
        );
    }

    static invalidIdentifier(
        name,
        location = null
    ) {
        return new LanguageRefactoringError(
            `«${name}» no es un identificador CLRS válido.`,
            {
                code:
                    "CLRS_RENAME_INVALID_IDENTIFIER",
                location
            }
        );
    }

    static reservedIdentifier(
        name,
        location = null
    ) {
        return new LanguageRefactoringError(
            `«${name}» es una palabra reservada de CLRS y no puede usarse como nombre.`,
            {
                code:
                    "CLRS_RENAME_RESERVED_IDENTIFIER",
                location
            }
        );
    }

    /** El símbolo nace en un archivo incluido: se renombra desde allí. */
    static foreignSymbol(
        name,
        sourceName,
        location = null
    ) {
        return new LanguageRefactoringError(
            `«${name}» está declarado en ${sourceName}; renómbralo desde ese archivo.`,
            {
                code:
                    "CLRS_RENAME_FOREIGN_SYMBOL",
                location
            }
        );
    }

    static collision(
        name,
        location = null
    ) {
        return new LanguageRefactoringError(
            `El nombre «${name}» ya identifica otro símbolo visible y el renombrado cambiaría el comportamiento del programa.`,
            {
                code:
                    "CLRS_RENAME_COLLISION",
                location
            }
        );
    }
}
