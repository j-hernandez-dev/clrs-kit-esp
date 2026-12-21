export class LanguageError extends Error {

    /**
     * @param {string} message
     * @param {string} [name]
     * @param {any} [location]
     * @param {{
     *   phase?: string|null,
     *   code?: string|null,
     *   diagnostics?: any[],
     *   cause?: any,
     *   audience?: "user"|"developer",
     *   publicMessage?: string,
     *   technicalMessage?: string,
     *   presented?: boolean,
     *   sourceId?: string|null
     * }} [options]
     */
    constructor(
        message,
        name = "LanguageError",
        location = null,
        options = {}
    ) {
        super(
            message,
            options.cause === undefined
                ? undefined
                : { cause: options.cause }
        );

        this.name = name;

        this.location = location;

        this.phase = options.phase ?? null;

        this.code = options.code ?? null;

        this.diagnostics = options.diagnostics ?? [];

        Object.defineProperties(this, {
            audience: {
                value:
                    options.audience ??
                    "user",
                writable: true
            },
            publicMessage: {
                value:
                    options.publicMessage ??
                    message,
                writable: true
            },
            technicalMessage: {
                value:
                    options.technicalMessage ??
                    message,
                writable: true
            },
            presented: {
                value:
                    options.presented ??
                    false,
                writable: true
            },
            // Archivo de origen del error cuando el programa reúne varios.
            sourceId: {
                value:
                    options.sourceId ??
                    location?.sourceId ??
                    null,
                writable: true
            },
            // Cómo nombrar los archivos del programa al presentarlo:
            // `{ rootSourceId, sourceName }`, o null.
            sourceDisplay: {
                value: null,
                writable: true
            }
        });
    }

    toJSON() {
        return {
            name: this.name,
            message: this.message,
            phase: this.phase,
            code: this.code,
            location: this.location,
            diagnostics: this.diagnostics,
            ...(
                this.sourceId == null
                    ? {}
                    : { sourceId: this.sourceId }
            )
        };
    }
}
