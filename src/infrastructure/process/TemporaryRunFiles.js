import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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

function resolveTarget(options) {
    const paths = options.path ?? path;
    const parent = paths.resolve((options.tmpdir ?? tmpdir)());
    const prefix = options.prefix ?? "clrs-run-";
    if (typeof prefix !== "string" || !/^clrs-[a-z0-9-]*-$/u.test(prefix)) {
        throw new TypeError("El prefijo temporal de CLRS no es válido.");
    }
    return { paths, parent, prefix, template: paths.join(parent, prefix) };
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
