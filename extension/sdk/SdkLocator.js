import { execFile } from "node:child_process";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { ApplicationError } from "../../src/api/shared/application.js";
import { MINIMUM_SDK_VERSION, checkVersion, readVersion } from "./SdkVersion.js";

export const SdkProblem = Object.freeze({
    NOT_FOUND: "CLRS_SDK_NOT_FOUND",
    WRONG_FOLDER: "CLRS_SDK_WRONG_FOLDER",
    OLD: "CLRS_SDK_OLD",
    NEW: "CLRS_SDK_NEW",
    BROKEN: "CLRS_SDK_BROKEN",
    UNSUPPORTED: "CLRS_SDK_UNSUPPORTED"
});

/** La última versión de CLRS Kit que no necesita el SDK: la que sirve en los equipos para los que no lo hay. */
export const PREVIOUS_VERSION = "3.0.0";

const CODES = new Set(Object.values(SdkProblem));

/** Si algo falla porque no hay un SDK que sirva. Entonces `publicMessage` dice qué hacer. */
export const isSdkProblem = error => CODES.has(error?.code);

// La primera vez, un antivirus puede revisar el programa antes de abrirlo.
const ANSWER_LIMIT_MS = 20_000;

/**
 * Encuentra CLRS SDK en este equipo.
 *
 * Mira cada vez que se le pregunta: así reconoce el que se acaba de instalar, de
 * actualizar o de quitar. Sólo le pide la versión si el archivo cambió.
 *
 * @typedef {Readonly<{ command: string, folder: string, version: string }>} Sdk
 *   `command` es el ejecutable `clrs` y `folder`, la carpeta en la que está. Mientras el archivo no cambie, es
 *   siempre el mismo objeto.
 */
export class SdkLocator {
    // Lo que se sabe de cada archivo, mientras no cambie.
    #known = new Map();

    /**
     * @param {{
     *   readFolder: () => string, platform?: string, architecture?: string, environment?: NodeJS.ProcessEnv, home?: string,
     *   ask?: (command: string) => Promise<string>
     * }} options `readFolder` da la carpeta que eligió la persona, o un texto vacío.
     */
    constructor({ readFolder, platform = process.platform, architecture = process.arch, environment = process.env, home = homedir(), ask = askVersion }) {
        this.readFolder = readFolder;
        this.platform = platform;
        this.architecture = architecture;
        this.environment = environment;
        this.home = home;
        this.ask = ask;
    }

    /**
     * @param {string} [chosen] dónde buscarlo; si está vacía, donde suele estar
     * @returns {Promise<Sdk>} Si no hay ninguno que sirva, falla con uno de los códigos de `SdkProblem`.
     */
    async find(chosen = this.readFolder()) {
        if (chosen !== "") {
            const command = this.#lookIn(chosen);

            if (command == null) {
                throw problem(SdkProblem.WRONG_FOLDER, `En la carpeta que indicaste no está CLRS SDK: ${chosen}`);
            }

            return this.#check(command);
        }

        for (const folder of this.#installationFolders()) {
            const command = this.#lookIn(folder);

            if (command != null) { return this.#check(command); }
        }

        for (const folder of this.#searchPath()) {
            const command = this.#commandIn(folder);

            // Otro programa puede llamarse igual: sólo cuenta si es CLRS SDK.
            if (command != null && (await this.#read(command).catch(() => null))?.version != null) { return this.#check(command); }
        }

        const system = this.#unsupportedSystem;

        throw system == null
            ? problem(SdkProblem.NOT_FOUND, "Para leer y ejecutar tus programas hace falta instalar CLRS SDK. Desde la versión 4, CLRS Kit ya no lo hace por su cuenta.")
            : problem(SdkProblem.UNSUPPORTED, `Esta versión de CLRS Kit no funciona en ${system}, porque necesita CLRS SDK, que sólo existe para Windows y Linux de 64 bits (x64). La versión ${PREVIOUS_VERSION} sí funciona aquí.`);
    }

    /** El sistema de este equipo, si no hay un SDK para él. Windows para ARM abre los programas de x64. */
    get #unsupportedSystem() {
        switch (this.platform) {
            case "win32": return null;
            case "linux": return this.architecture === "x64" ? null : `Linux para ${this.architecture}`;
            case "darwin": return "macOS";
            default: return "este sistema";
        }
    }

    /** Donde lo dejan los instaladores. */
    #installationFolders() {
        const { LOCALAPPDATA } = this.environment;

        if (this.platform === "win32") { return LOCALAPPDATA ? [path.join(LOCALAPPDATA, "Programs", "CLRS SDK")] : []; }

        // El enlace existe también si se instaló en otra carpeta.
        return [path.join(this.home, ".local", "share", "clrs-sdk"), path.join(this.home, ".local", "bin")];
    }

    /** Las carpetas del `PATH`. Una relativa dependería de desde dónde se abrió el editor. */
    #searchPath() {
        const value = this.environment.PATH ?? this.environment.Path ?? "";

        return value.split(path.delimiter).map(folder => folder.replace(/^"(.*)"$/u, "$1")).filter(folder => path.isAbsolute(folder));
    }

    /** Vale la carpeta del SDK, la de sus programas o el propio `clrs`. */
    #lookIn(place) {
        return path.isAbsolute(place)
            ? this.#commandIn(path.join(place, "bin")) ?? this.#commandIn(place) ?? this.#accept(place)
            : null;
    }

    #commandIn(folder) {
        return this.#accept(path.join(folder, this.#name));
    }

    get #name() {
        return this.platform === "win32" ? "clrs.exe" : "clrs";
    }

    /** La ruta de verdad de un `clrs`, o null si ahí no hay uno que se pueda ejecutar. */
    #accept(file) {
        if (path.basename(file).toLowerCase() !== this.#name) { return null; }

        try {
            const command = realpathSync(file);

            if (!statSync(command).isFile()) { return null; }
            accessSync(command, constants.X_OK);

            return command;
        } catch {
            return null;
        }
    }

    async #check(command) {
        let known;

        try {
            known = await this.#read(command);
        } catch (error) {
            throw problem(SdkProblem.BROKEN, `CLRS SDK está en ${path.dirname(command)}, pero no se pudo abrir: ${error.message}`, error);
        }

        const { version } = known;

        switch (version == null ? null : checkVersion(version)) {
            case null:
                throw problem(SdkProblem.BROKEN, `El programa «clrs» que está en ${path.dirname(command)} no es el de CLRS SDK.`);
            case "old":
                throw problem(SdkProblem.OLD, `CLRS Kit necesita CLRS SDK ${MINIMUM_SDK_VERSION} o posterior, y el instalado es el ${version}. Para actualizarlo, descarga el nuevo e instálalo encima.`);
            case "new":
                throw problem(SdkProblem.NEW, `Esta versión de CLRS Kit no conoce CLRS SDK ${version}. Actualiza la extensión para poder usarlo.`);
            default:
                return known.sdk ??= Object.freeze({ command, folder: path.dirname(command), version });
        }
    }

    /** La versión de un `clrs`, o null si no es el del SDK. */
    async #read(command) {
        const { mtimeMs, size } = statSync(command);
        const known = this.#known.get(command);

        if (known?.mtimeMs === mtimeMs && known.size === size) { return known; }

        const read = { mtimeMs, size, version: readVersion(await this.ask(command)), sdk: null };

        this.#known.set(command, read);

        return read;
    }
}

function problem(code, message, cause) {
    return new ApplicationError(message, { code, cause });
}

/** @returns {Promise<string>} lo que contesta `clrs --version` */
function askVersion(command) {
    return new Promise((resolve, reject) => {
        execFile(command, ["--version"], { cwd: path.dirname(command), timeout: ANSWER_LIMIT_MS, windowsHide: true }, (error, output, complaint) => {
            if (error == null) {
                resolve(output);
            } else {
                // Lo que explica el sistema, como que falta una biblioteca, vale más que el código de salida.
                reject(new Error(complaint.trim().split("\n")[0] || (error.killed ? "no contesta." : error.message)));
            }
        });
    });
}
