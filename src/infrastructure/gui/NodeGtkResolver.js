import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { NODE_GTK_RUNTIME_DEPENDENCY as dependency } from "../../standard-library/gui/GuiContract.js";
import { inspectManagedPath, isInsideDirectory } from "../process/ManagedPaths.js";
import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";

export class NodeGtkResolver {
    constructor(processAdapter) { this.process = processAdapter; }

    async resolve(packages, runtime, { signal } = {}) {
        try {
            checkGuiCancellation(signal);
            await inspectManagedPath(packages, packages, { kind: "directory" });
            const root = await realpath(packages);
            const packageRoot = path.join(root, "node_modules", dependency.name);
            await inspectManagedPath(root, packageRoot, { kind: "directory" });
            const result = await this.process.run(runtime.executable, ["--input-type=module", "-e", `
                const entryUrl = import.meta.resolve('node-gtk');
                const manifestUrl = import.meta.resolve('node-gtk/package.json');
                console.log(JSON.stringify({entryUrl, manifestUrl}));
            `], { cwd: root, signal });
            if (result.code !== 0) { throw new Error("La resolución pública ESM falló."); }
            const resolved = JSON.parse(result.stdout);
            const entry = fileURLToPath(resolved.entryUrl);
            const manifestFile = fileURLToPath(resolved.manifestUrl);
            if (!isInsideDirectory(packageRoot, entry)
                || path.relative(path.join(packageRoot, "package.json"), manifestFile) !== "") {
                throw new Error("La dependencia no pertenece a la instalación privada fijada.");
            }
            await inspectManagedPath(root, entry, { kind: "file" });
            await inspectManagedPath(root, manifestFile, { kind: "file" });
            const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
            if (manifest.name !== dependency.name || manifest.version !== dependency.version) {
                throw new Error("El paquete privado no coincide con la identidad fijada.");
            }
            checkGuiCancellation(signal);
            return Object.freeze({ entryUrl: pathToFileURL(entry).href, manifestUrl: pathToFileURL(manifestFile).href,
                packageRoot, version: manifest.version });
        } catch (error) {
            checkGuiCancellation(signal);
            throw new GuiDependencyError("CLRS_GUI_DEP_RESOLUTION_FAILED", error);
        }
    }
}
