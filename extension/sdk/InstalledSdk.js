import { SdkProblem } from "./SdkLocator.js";

/** Se arreglan instalando algo, y mirar si ya está no abre ningún programa. */
const WORTH_WATCHING = new Set([SdkProblem.NOT_FOUND, SdkProblem.WRONG_FOLDER, SdkProblem.OLD]);
const WATCH_EVERY_MS = 3000;
const WATCH_AT_MOST_MS = 20 * 60_000;

/** El CLRS SDK de este equipo, para todo lo que lo usa: quien lo encuentra lo cuenta a los demás. */
export class InstalledSdk {
    #locator;
    #host;
    #listeners = new Set();
    #last = null;
    /** Lo último que se enseñó: un SDK, o por qué no lo hay. */
    #shown = null;
    #isReady = false;
    /** Si se dijo que falta, y hay que decir cuándo está. */
    #isAwaited = false;
    #watch = null;

    /**
     * @param {{ find: (folder?: string) => Promise<import("./SdkLocator.js").Sdk> }} locator
     * @param {import("../adapters/VSCodeSdkHost.js").VSCodeSdkHost} host
     */
    constructor(locator, host) {
        this.#locator = locator;
        this.#host = host;
    }

    /** Falla con uno de los códigos de `SdkProblem` si no hay ninguno que sirva. */
    async find() {
        let sdk;

        try {
            sdk = await this.#locator.find();
        } catch (error) {
            this.#isReady = false;
            this.#show(error.publicMessage, null, error);
            throw error;
        }

        this.#isReady = true;
        this.#stopWatching();
        this.#show(sdk, sdk);
        if (sdk !== this.#last) {
            this.#last = sdk;
            this.#host.addToTerminals(sdk);
            for (const listener of this.#listeners) { listener(sdk); }
        }
        if (this.#isAwaited) {
            this.#isAwaited = false;
            this.#host.welcome(sdk);
        }

        return sdk;
    }

    #show(state, sdk, error) {
        if (state === this.#shown) { return; }

        this.#shown = state;
        this.#host.show(sdk, error);
    }

    explain(error) {
        this.#isAwaited = true;
        if (WORTH_WATCHING.has(error.code)) { this.#startWatching(); }
        this.#host.explain(error);
    }

    /** Si no hay ninguno que sirva, lo dice. Para lo que se puede abrir igualmente, y funcionará en cuanto lo haya. */
    async explainIfMissing() {
        try {
            await this.find();
        } catch (error) {
            this.explain(error);
        }
    }

    /** Abre la página de descarga. No descarga ni instala nada. */
    async download() {
        // También se puede volver a descargar para actualizarlo: entonces no hay nada que esperar.
        if (!this.#isReady) {
            this.#isAwaited = true;
            this.#startWatching();
        }
        await this.#host.openDownload();
    }

    /** Pregunta en qué carpeta está, y sólo la guarda si ahí hay uno que sirva. */
    async chooseFolder() {
        const folder = await this.#host.askForFolder();

        if (folder == null) { return; }

        try {
            await this.#locator.find(folder);
        } catch (error) {
            this.explain(error);
            return;
        }

        this.#isAwaited = true;
        await this.#host.saveFolder(folder);
        await this.find();
    }

    /** Avisa cuando se encuentra uno distinto del anterior, también si es el mismo y se actualizó. */
    onDidChange(listener) {
        this.#listeners.add(listener);

        return { dispose: () => { this.#listeners.delete(listener); } };
    }

    dispose() {
        this.#stopWatching();
        this.#listeners.clear();
    }

    /**
     * Mira cada poco si ya está. Al volver a la ventana se mira igualmente, pero se puede instalar sin salir de ella, desde
     * una terminal, o con el inicio guiado a la vista.
     */
    #startWatching() {
        const end = Date.now() + WATCH_AT_MOST_MS;

        this.#stopWatching();
        this.#watch = setInterval(() => {
            if (Date.now() > end) { this.#stopWatching(); }
            this.find().catch(() => { /* Todavía no está. Por qué, ya se dijo. */ });
        }, WATCH_EVERY_MS);
    }

    #stopWatching() {
        clearInterval(this.#watch);
        this.#watch = null;
    }
}
