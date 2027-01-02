import path from "node:path";

import { applicationFailure, applicationSuccess, requirePort } from "../../src/api/shared/application.js";
import { generate, Product } from "../sdk/SdkGeneration.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { prepareProgram } from "./ProgramPreparation.js";

const SHOW = "Mostrar en la carpeta";
const WORKING = { [Product.COMPILED]: "Compilando", [Product.EXECUTABLE]: "Creando el ejecutable de" };

/** Crea junto a un programa lo que se entrega de él: compilado, o como un ejecutable. */
export class GenerationController {
    #host;
    #sdk;
    #capabilities;
    #presenter;
    #generate;

    constructor({ host, sdk, capabilities, presenter, generate: create = generate }) {
        this.#host = requirePort(host, "codeHost", ["getActiveDocument", "showProgress", "revealFile"]);
        this.#sdk = requirePort(sdk, "sdk", ["find", "explain"]);
        this.#capabilities = requirePort(capabilities, "workspaceCapabilities", ["check"]);
        this.#presenter = requirePort(presenter, "notificationPresenter", ["present", "info"]);
        this.#generate = create;
    }

    /**
     * @param {string} product uno de `Product`
     * @param {any} [uri] el documento del botón que se pulsó
     */
    async generate(product, uri = null) {
        const document = this.#host.getActiveDocument(uri);
        const present = error => this.#presenter.present(applicationFailure(error));
        const { sdk, result } = await prepareProgram(document, {
            capability: WorkspaceCapability.WRITE_FILES, capabilities: this.#capabilities, sdk: this.#sdk, present
        });

        if (result != null) { return result; }

        const { filePath } = document;
        let created;

        try {
            created = await this.#host.showProgress(
                `${WORKING[product]} ${path.basename(filePath)}…`, () => this.#generate(sdk, { product, filePath })
            );
        } catch (error) {
            return present(error);
        }
        void this.#tell(created);

        return applicationSuccess({ filePath: created.filePath });
    }

    async #tell({ filePath, size, notes }) {
        const message = [`Se creó «${path.basename(filePath)}» (${size}), en la carpeta del programa.`, ...notes].join(" ");

        if (await this.#presenter.info(message, SHOW) === SHOW) { await this.#host.revealFile(filePath); }
    }
}
