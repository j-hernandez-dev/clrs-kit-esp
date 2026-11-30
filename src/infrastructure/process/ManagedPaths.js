import * as fs from "node:fs/promises";
import path from "node:path";

export class ManagedPathError extends Error {
    constructor(message) {
        super(message);
        this.name = "ManagedPathError";
    }
}

export function isInsideDirectory(root, target) {
    const relative = path.relative(root, target);
    return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

/** Comprueba el ancla y cada componente administrado, sin seguir enlaces. */
export async function inspectManagedPath(root, target, { kind = "any", allowMissing = false, fileSystem = fs } = {}) {
    if (!path.isAbsolute(root) || !path.isAbsolute(target)) {
        throw new ManagedPathError("Las rutas administradas deben ser absolutas.");
    }
    const anchor = path.resolve(root);
    const fullPath = path.resolve(target);
    const relative = path.relative(anchor, fullPath);
    if (relative !== "" && !isInsideDirectory(anchor, fullPath)) {
        throw new ManagedPathError("El destino sale del directorio administrado.");
    }
    const components = relative === "" ? [] : relative.split(path.sep);
    let current = anchor;
    for (let index = 0; index <= components.length; index += 1) {
        if (index > 0) { current = path.join(current, components[index - 1]); }
        let info;
        try { info = await fileSystem.lstat(current); }
        catch (error) {
            if (error.code === "ENOENT" && allowMissing && index > 0) { return null; }
            throw error;
        }
        const expected = index === components.length ? kind : "directory";
        if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile())
            || (expected === "directory" && !info.isDirectory())
            || (expected === "file" && !info.isFile())) {
            throw new ManagedPathError("La ruta administrada tiene un enlace o un tipo no permitido.");
        }
        if (index === components.length) { return info; }
    }
}
