import { spawn } from "node:child_process";

const HEADER_END = "\r\n\r\n";
// Al cerrar su entrada termina solo. Esto es por si no lo hiciera.
const FAREWELL_MS = 2000;
const COMPLAINT_LIMIT = 2000;

/** Uno de los servidores de `clrs`, y los mensajes que van y vienen: cada uno, con su tamaño delante. */
export class SdkProcess {
    #child;
    #chunks = [];
    #size = 0;
    #expected = null;
    #complaint = "";
    #isClosed = false;

    /**
     * @param {string} command el ejecutable `clrs`
     * @param {{
     *   order: string, folder: string, onMessage: (message: any) => void, onClose: (reason: string) => void,
     *   open?: typeof spawn
     * }} options `onClose` avisa una sola vez de que terminó, con lo que dijo antes.
     */
    constructor(command, { order, folder, onMessage, onClose, open = spawn }) {
        this.onMessage = onMessage;
        this.onClose = onClose;
        this.#child = open(command, [order], { cwd: folder, stdio: "pipe", windowsHide: true });
        this.#child.on("error", error => this.#close(error.message));
        this.#child.on("close", () => this.#close(this.#complaint.trim()));
        // Escribir a un proceso que ya terminó no es un fallo: `close` avisa.
        this.#child.stdin.on("error", () => {});
        this.#child.stdout.on("data", chunk => this.#receive(chunk));
        this.#child.stderr.on("data", chunk => {
            this.#complaint = (this.#complaint + chunk).slice(-COMPLAINT_LIMIT);
        });
    }

    get isClosed() {
        return this.#isClosed;
    }

    send(message) {
        if (!this.#child.stdin.writable) { return; }

        const content = Buffer.from(JSON.stringify(message), "utf8");

        this.#child.stdin.write(`Content-Length: ${content.length}${HEADER_END}`);
        this.#child.stdin.write(content);
    }

    /** Cierra su entrada: el servidor termina, y con él el programa que tenga en marcha. */
    dispose() {
        if (this.#child.exitCode != null || this.#child.stdin.writableEnded) { return; }

        this.#child.stdin.end();
        setTimeout(() => this.#child.kill(), FAREWELL_MS).unref();
    }

    /** Un mensaje puede llegar en varias partes, y varios, en una. */
    #receive(chunk) {
        this.#chunks.push(chunk);
        this.#size += chunk.length;

        // Las partes sólo se unen cuando hay un mensaje entero: uno con muchos pasos llega en cientos.
        while (this.#size > 0 && (this.#expected == null || this.#size >= this.#expected)) {
            const buffer = this.#chunks.length === 1 ? this.#chunks[0] : Buffer.concat(this.#chunks);

            this.#chunks = [buffer];
            if (this.#expected == null) {
                const end = buffer.indexOf(HEADER_END);

                if (end < 0) { return; }

                const length = /Content-Length: *(\d+)/iu.exec(buffer.toString("latin1", 0, end))?.[1];

                this.#expected = Number(length ?? 0);
                this.#keep(buffer.subarray(end + HEADER_END.length));
            } else {
                const text = buffer.toString("utf8", 0, this.#expected);

                this.#keep(buffer.subarray(this.#expected));
                this.#expected = null;
                if (text !== "") { this.onMessage(JSON.parse(text)); }
            }
        }
    }

    #keep(rest) {
        this.#chunks = rest.length === 0 ? [] : [rest];
        this.#size = rest.length;
    }

    #close(reason) {
        if (this.#isClosed) { return; }

        this.#isClosed = true;
        this.onClose(reason);
    }
}

/** Por qué no hay respuesta, para la persona. */
export function describeEarlyEnd(reason) {
    return `CLRS SDK terminó antes de tiempo.${reason === "" ? "" : ` ${reason}`}`;
}
