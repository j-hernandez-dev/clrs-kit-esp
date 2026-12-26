import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { NODE_GTK_RUNTIME_DEPENDENCY as dependency } from "../../standard-library/gui/GuiContract.js";
import { isInsideDirectory } from "../process/ManagedPaths.js";

/**
 * Recuerda, entre un programa y el siguiente, que la instalación ya se comprobó cargando GTK.
 * Sólo en Windows: ahí GTK viene entero en la carpeta privada, y sus archivos dicen si algo
 * cambió. En los demás sistemas puede cambiar sin que cambie esta carpeta.
 */
export class ValidatedInstallation {
    constructor(layout) { this.layout = layout; }

    get file() { return path.join(this.layout.root, "validated.json"); }

    /** Lo que se supo al comprobarla, o nulo si no consta o ya no es la misma. */
    async recall(runtime) {
        try {
            await this.layout.assertSafe(this.file, { kind: "file", allowMissing: false });
            const { evidence, entryUrl, gtkVersion } = JSON.parse(await fs.readFile(this.file, "utf8"));
            const current = await this.collectEvidence(runtime);
            return current && isDeepStrictEqual(evidence, current)
                && isInsideDirectory(this.packageRoot, fileURLToPath(entryUrl)) ? { entryUrl, gtkVersion } : null;
        } catch { return null; }
    }

    async remember(runtime, { entryUrl, gtkVersion }) {
        const temporary = path.join(this.layout.root, "validated-" + randomUUID());
        try {
            const evidence = await this.collectEvidence(runtime);
            if (!evidence) { return; }
            await fs.writeFile(temporary, JSON.stringify({ evidence, entryUrl, gtkVersion }), { flag: "wx" });
            await fs.rename(temporary, this.file);
        } catch { await fs.rm(temporary, { force: true }).catch(() => {}); /* Sólo ahorra tiempo: sin él se comprueba otra vez. */ }
    }

    get packageRoot() { return path.join(this.layout.packages, "node_modules", dependency.name); }

    // La fecha de una carpeta cambia al agregar, quitar o renombrar cualquiera de sus archivos.
    async collectEvidence({ platform, arch, abi, version, executable }) {
        if (platform !== "win32") { return null; }
        const bundle = path.join(this.packageRoot, "lib", "binding", `node-v${abi}-${platform}-${arch}`);
        const targets = [executable, path.join(this.layout.packages, "package-lock.json"), path.join(this.packageRoot, "package.json"),
            path.join(this.packageRoot, "lib"), bundle, path.join(bundle, "node_gtk.node"), path.join(bundle, "girepository-1.0"),
            path.join(bundle, "share", "glib-2.0", "schemas"), path.join(bundle, "share", "glib-2.0", "schemas", "gschemas.compiled")];
        const files = await Promise.all(targets.map(async target => {
            const { size, mtimeMs } = await fs.stat(target);
            return [target, size, mtimeMs];
        }));
        return { dependency: [dependency.version, dependency.minimumGtkVersion], node: [version, abi, arch], files };
    }
}
