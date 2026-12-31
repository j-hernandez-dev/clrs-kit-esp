/** Un error de la extensión, con un mensaje que se puede enseñar. */
export class LanguageError extends Error {

    /**
     * @param {string} message
     * @param {string} name
     * @param {any} location dónde está en el programa, o null
     * @param {{
     *   phase?: string|null, code?: string|null, diagnostics?: any[], cause?: any,
     *   audience?: "user"|"developer", publicMessage?: string, technicalMessage?: string
     * }} [options] `audience`: a quién le sirve. Si es a quien desarrolla la extensión, `publicMessage` es lo que ve la persona.
     */
    constructor(message, name, location, {
        phase = null, code = null, diagnostics = [], cause, audience = "user", publicMessage = message, technicalMessage = message
    } = {}) {
        super(message, cause === undefined ? undefined : { cause });

        this.name = name;
        this.location = location;
        this.phase = phase;
        this.code = code;
        this.diagnostics = diagnostics;
        this.audience = audience;
        this.publicMessage = publicMessage;
        this.technicalMessage = technicalMessage;
    }
}
