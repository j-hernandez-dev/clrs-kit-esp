/** El CLRS SDK de este equipo, para todo lo que lo usa: quien lo encuentra lo cuenta a los demás. */
export class InstalledSdk {
    #locator;
    #host;
    #listeners = new Set();
    #last = null;

    /**
     * @param {{ find: () => Promise<import("./SdkLocator.js").Sdk> }} locator
     * @param {{ explain: (error: any) => void, addToTerminals: (sdk: any) => void }} host
     */
    constructor(locator, host) {
        this.#locator = locator;
        this.#host = host;
    }

    /** Falla con uno de los códigos de `SdkProblem` si no hay ninguno que sirva. */
    async find() {
        const sdk = await this.#locator.find();

        if (sdk !== this.#last) {
            this.#last = sdk;
            this.#host.addToTerminals(sdk);
            for (const listener of this.#listeners) { listener(sdk); }
        }

        return sdk;
    }

    explain(error) {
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

    /** Avisa cuando se encuentra uno distinto del anterior, también si es el mismo y se actualizó. */
    onDidChange(listener) {
        this.#listeners.add(listener);

        return { dispose: () => { this.#listeners.delete(listener); } };
    }
}
