import { mkdtempSync, rmSync } from "node:fs";
import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Lo que nombra a cada carpeta temporal. Sólo éstas se retiran si quedan abandonadas. */
export const RunFilesPrefix = Object.freeze({ PROGRAM: "clrs-run-", TERMINAL: "clrs-terminal-", TESTS: "clrs-pruebas-" });

/** Tras el prefijo va el proceso que la creó, salvo en las de versiones anteriores, y lo que añade `mkdtemp`. */
const RUN_DIRECTORY = /^clrs-(?:run|terminal|pruebas)-(?:(?<owner>\d+)-)?[A-Za-z0-9]{6}$/u;
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;
const REMOVE_OPTIONS = Object.freeze({ recursive: true, force: true, maxRetries: 3, retryDelay: 50 });

/** Directorio exclusivo. Sólo el propietario de la ejecución puede descartarlo. */
export async function createTemporaryRunFiles(options = {}) {
    const target = resolveTarget(options);
    const directory = await (options.mkdtemp ?? mkdtemp)(target.template);
    return createRunFiles(target, directory, options.remove ?? rm);
}

/** Para la preparación síncrona de una terminal de VS Code. */
export function createTemporaryRunFilesSync(options = {}) {
    const target = resolveTarget(options);
    const directory = (options.mkdtemp ?? mkdtempSync)(target.template);
    return createRunFiles(target, directory, options.remove ?? rmSync);
}

/**
 * Retira las carpetas que dejó un proceso al cerrarse de golpe. Debe hacer un día
 * que no cambian y no seguir abierto quien las creó: otra ventana puede tener un
 * programa esperando. Lo que no se puede leer o borrar se deja.
 *
 * @returns {Promise<number>} cuántas retiró
 */
export async function removeAbandonedRunFiles(options = {}) {
    const parent = path.resolve((options.tmpdir ?? tmpdir)());
    const now = (options.now ?? Date.now)();
    const isRunning = options.isRunning ?? isProcessRunning;
    const user = process.getuid?.();
    let removed = 0;

    for (const name of await readdir(parent).catch(() => [])) {
        const match = RUN_DIRECTORY.exec(name);

        if (match == null) { continue; }

        const directory = path.join(parent, name);

        try {
            const info = await lstat(directory);
            const { owner } = match.groups;

            // En Linux, la carpeta temporal es de todos los usuarios.
            if (!info.isDirectory() || (user != null && info.uid !== user) || (owner != null && isRunning(Number(owner)))) { continue; }

            const files = await Promise.all((await readdir(directory)).map(file => lstat(path.join(directory, file))));

            if (now - Math.max(...[info, ...files].map(({ mtimeMs }) => mtimeMs)) < ABANDONED_AFTER_MS) { continue; }
            await (options.remove ?? rm)(directory, REMOVE_OPTIONS);
            removed += 1;
        } catch {
            // Otra ventana pudo retirarla a la vez.
        }
    }

    return removed;
}

function isProcessRunning(id) {
    try {
        process.kill(id, 0);
        return true;
    } catch (error) {
        // Existe, aunque sea de otro usuario.
        return error.code === "EPERM";
    }
}

function resolveTarget(options) {
    const paths = options.path ?? path;
    const parent = paths.resolve((options.tmpdir ?? tmpdir)());
    const prefix = options.prefix ?? RunFilesPrefix.PROGRAM;
    if (typeof prefix !== "string" || !/^clrs-[a-z0-9-]*-$/u.test(prefix)) {
        throw new TypeError("El prefijo temporal de CLRS no es válido.");
    }
    return { paths, parent, prefix, template: paths.join(parent, `${prefix}${process.pid}-`) };
}

function createRunFiles({ paths, parent, prefix }, created, remove) {
    const directory = paths.resolve(created);
    const leaf = paths.basename(directory);
    if (paths.dirname(directory) !== parent || !leaf.startsWith(prefix) || leaf === prefix) {
        throw new Error("La carpeta temporal de CLRS no pertenece a esta ejecución.");
    }

    let removal;
    let disposed = false;
    return Object.freeze({
        directory,
        file(name) {
            if (typeof name !== "string" || !name || name === "." || name === ".." || /[/\\:\u0000]/u.test(name)) {
                throw new TypeError("Una ruta temporal debe nombrar un solo archivo de la ejecución.");
            }
            return paths.join(directory, name);
        },
        dispose() {
            if (disposed) { return removal; }
            // Si la eliminación falla, el mismo propietario puede reintentar.
            const result = remove(directory, REMOVE_OPTIONS);
            disposed = true;
            if (typeof result?.then === "function") {
                removal = Promise.resolve(result).catch(error => {
                    disposed = false;
                    throw error;
                });
            }
            return removal;
        }
    });
}
