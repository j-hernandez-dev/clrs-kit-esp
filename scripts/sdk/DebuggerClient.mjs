import { spawn } from "node:child_process";

import { attendStop, describeEvent, pathOf, pointsOf } from "./DebuggerConversation.mjs";

/** Lo que puede tardar un programa. */
const LIMIT_MS = 30_000;

/**
 * Un editor que depura con `clrs dap` y abre una terminal para el programa.
 *
 * @param {string} command el ejecutable `clrs`
 * @param {{ files: Record<string, string>, input?: string }} program
 * @param {import("./FollowedPrograms.mjs").DebugSession} session
 * @param {{ directory: string }} options la carpeta del programa
 * @returns {Promise<any[]>} la conversación, como la da `debugWithReference`
 */
export async function debugWithCommand(command, { files, input = "" }, session, { directory }) {
    const connection = new Connection(command);
    const conversation = [];
    const request = async (name, args) => {
        const { success, message, body } = await connection.request(name, args);

        return { success, message, body };
    };
    const orders = [...session.orders];
    const timer = setTimeout(() => connection.stop(), LIMIT_MS);

    try {
        await request("initialize", { adapterID: "clrs", supportsRunInTerminalRequest: true });

        const launched = request("launch", {
            program: pathOf(Object.keys(files)[0]), stopOnEntry: session.stopOnEntry, cwd: directory,
            unsaved: Object.entries(files).map(([name, text]) => ({ path: pathOf(name), text }))
        });

        connection.openTerminal((await connection.next("runInTerminal")).arguments, input);
        await launched;
        for (const points of pointsOf(files, session)) { conversation.push(await request("setBreakpoints", points)); }
        conversation.push(await request("configurationDone"));

        for (;;) {
            const message = await connection.next();

            conversation.push(describeEvent(message));
            if (message.event === "stopped") { conversation.push(await attendStop(request, files, orders.shift())); }
            if (message.event === "terminated") { break; }
        }
        await request("disconnect");
    } finally {
        clearTimeout(timer);
        connection.stop();
    }
    // El aviso de que se puede configurar llega antes que cualquier respuesta posterior.
    return [conversation.find(({ event }) => event === "initialized"), ...conversation.filter(({ event }) => event !== "initialized")];
}

class Connection {
    #child;
    #terminal = null;
    #pending = new Map();
    #messages = [];
    #waiting = null;
    #buffer = Buffer.alloc(0);
    #sequence = 0;
    #hasEnded = false;

    constructor(command) {
        this.#child = spawn(command, ["dap"], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
        this.#child.stdin.on("error", () => {});
        this.#child.stdout.on("data", chunk => this.#receive(chunk));
        this.#child.on("close", () => {
            this.#hasEnded = true;
            this.#pending.forEach(({ reject }) => reject(new Error("El servidor terminó.")));
            this.#waiting?.reject(new Error("El servidor terminó."));
        });
    }

    request(command, args = {}) {
        const seq = this.#sequence += 1;

        this.#send({ seq, type: "request", command, arguments: args });

        return new Promise((resolve, reject) => { this.#pending.set(seq, { resolve, reject }); });
    }

    /** El siguiente mensaje que no es una respuesta, o la siguiente petición con ese nombre. */
    async next(command = null) {
        for (;;) {
            const index = this.#messages.findIndex(message => command == null || message.command === command);

            if (index >= 0) { return this.#messages.splice(index, 1)[0]; }
            if (this.#hasEnded) { throw new Error("El servidor terminó."); }
            await new Promise((resolve, reject) => { this.#waiting = { resolve, reject }; });
        }
    }

    openTerminal({ args: [command, ...args], cwd }, input) {
        this.#terminal = spawn(command, args, { cwd, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
        // Un programa que no lee puede terminar antes de recibir la entrada.
        this.#terminal.stdin.on("error", () => {});
        this.#terminal.stdin.end(input);
        this.#send({ seq: this.#sequence += 1, type: "response", request_seq: 2, success: true, command: "runInTerminal", body: {} });
    }

    stop() {
        this.#child.kill();
        this.#terminal?.kill();
    }

    #send(message) {
        const content = Buffer.from(JSON.stringify(message), "utf8");

        this.#child.stdin.write(`Content-Length: ${content.length}\r\n\r\n`);
        this.#child.stdin.write(content);
    }

    #receive(chunk) {
        this.#buffer = Buffer.concat([this.#buffer, chunk]);
        for (;;) {
            const end = this.#buffer.indexOf("\r\n\r\n");
            const length = end < 0 ? 0 : Number(/Content-Length: (\d+)/u.exec(this.#buffer.toString("latin1", 0, end))[1]);

            if (end < 0 || this.#buffer.length < end + 4 + length) { return; }

            const message = JSON.parse(this.#buffer.toString("utf8", end + 4, end + 4 + length));

            this.#buffer = this.#buffer.subarray(end + 4 + length);
            if (message.type === "response") {
                this.#pending.get(message.request_seq)?.resolve(message);
                this.#pending.delete(message.request_seq);
            } else {
                this.#messages.push(message);
                this.#waiting?.resolve();
                this.#waiting = null;
            }
        }
    }
}
