import { applicationSuccess } from "../../src/api/shared/application.js";
import { DisposableStore } from "../application/DisposableStore.js";

/**
 * El enlace del panel con el documento que muestra. Las versiones de dos
 * documentos no se comparan: al mostrar otro, o el mismo vuelto a abrir, empieza
 * un enlace nuevo y el anterior deja de valer. Quien espera algo guarda su enlace
 * y, al seguir, pregunta si todavía es el vigente.
 */
export class DiagramBinding {
    #resources = new DisposableStore();

    /** @param {number} id @param {{ isConfirmed: boolean }} options */
    constructor(id, panel, document, { isConfirmed }) {
        this.id = id;
        this.panel = panel;
        this.document = document;
        // Hasta que la vista confirma el enlace, lo que envíe puede ser de una
        // figura del documento anterior.
        this.isConfirmed = isConfirmed;
    }

    get version() {
        return this.document.version ?? null;
    }

    get isClosed() {
        return this.document.document?.isClosed === true;
    }

    /** El panel sigue mostrando este documento, aunque su archivo se haya cerrado. */
    get isShown() {
        return !this.#resources.disposed;
    }

    /** Se muestra y se puede usar: su archivo sigue abierto. */
    get isCurrent() {
        return this.isShown && !this.isClosed;
    }

    post(message) {
        return this.isShown ? this.panel.postMessage(message) : false;
    }

    own(...resources) {
        this.#resources.add(...resources);
    }

    dispose() {
        this.#resources.dispose();
    }
}

/** Una petición que ya no corresponde a lo que se ve no es un error. */
export function ignoreRequest(reason) {
    return applicationSuccess({ ignored: true, reason });
}
