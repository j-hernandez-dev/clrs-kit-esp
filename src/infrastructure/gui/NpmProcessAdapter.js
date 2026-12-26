import path from "node:path";
import { readFile, realpath } from "node:fs/promises";
import { NODE_GTK_RUNTIME_DEPENDENCY as dependency } from "../../standard-library/gui/GuiContract.js";
import { findNpmCli } from "./NodeRuntimeInspector.js";
import { requireProcessSuccess } from "./GuiProcessAdapter.js";
import { inspectManagedPath, isInsideDirectory } from "../process/ManagedPaths.js";
import { readPrivateGuiLock } from "./PrivateGuiProject.js";
import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";

export class NpmProcessAdapter {
    constructor(processAdapter, options = {}) {
        this.process = processAdapter;
        this.findCli = options.findCli ?? findNpmCli;
        // Descarga decenas de megabytes: el límite es para un proceso colgado, no para una conexión lenta.
        this.timeoutMs = options.timeoutMs ?? 1_800_000;
    }

    async install({ packages, cache, runtime, locked, signal }) {
        const npm = await this.findCli(runtime, this.process.environment);
        checkGuiCancellation(signal);
        try {
            await inspectManagedPath(packages, packages, { kind: "directory" });
            const root = await realpath(packages);
            checkGuiCancellation(signal);
            // El package.json privado fija la raíz mediante cwd. Con --prefix,
            // npm 10 en Windows se añade a sí mismo como dependencia "file:".
            const runNpm = async (command, extra = []) => requireProcessSuccess(
                await this.process.run(runtime.executable, [npm, command,
                    "--ignore-scripts", "--no-audit", "--no-fund", "--global=false", "--workspaces=false",
                    "--cache", cache, ...extra],
                { cwd: root, signal, timeoutMs: this.timeoutMs }), "CLRS_GUI_DEP_INSTALL_FAILED");
            if (!locked) {
                await runNpm("install", ["--package-lock-only", "--package-lock=true", "--lockfile-version=3"]);
            }
            // Instalar sólo después de fijar y validar un lock, incluso en el primer arranque.
            const lock = await readPrivateGuiLock(root);
            checkGuiCancellation(signal);
            await runNpm("ci");
            if (JSON.stringify(lock) !== JSON.stringify(await readPrivateGuiLock(root))) {
                throw new Error("La instalación modificó el lock privado.");
            }
            checkGuiCancellation(signal);

            // El install publicado de node-gtk habilita fallback-to-build. No lo ejecutamos.
            // Resolvemos el helper sin cargarlo. El Host comprueba su identidad
            // y su destino físico antes de ejecutarlo.
            const result = requireProcessSuccess(await this.process.run(runtime.executable, ["--input-type=module", "-e", `
                import {createRequire} from 'node:module';
                import {fileURLToPath} from 'node:url';
                const manifestUrl=import.meta.resolve('node-gtk/package.json');
                const resolver=createRequire(manifestUrl);
                const helperManifest=resolver.resolve('@mapbox/node-pre-gyp/package.json');
                console.log(JSON.stringify({gtkManifest:fileURLToPath(manifestUrl),helperManifest}));
            `], { cwd: root, signal }), "CLRS_GUI_DEP_INSTALL_FAILED");
            const { gtkManifest, helperManifest } = JSON.parse(result.stdout);
            const gtkRoot = path.join(root, "node_modules", dependency.name);
            if (typeof gtkManifest !== "string" || !path.isAbsolute(gtkManifest)
                || path.relative(path.join(gtkRoot, "package.json"), gtkManifest) !== ""
                || typeof helperManifest !== "string" || !path.isAbsolute(helperManifest)
                || !isInsideDirectory(path.join(root, "node_modules"), helperManifest)
                || path.basename(helperManifest) !== "package.json") {
                throw new Error("El instalador no pertenece a la instalación privada.");
            }
            await inspectManagedPath(root, gtkManifest, { kind: "file" });
            await inspectManagedPath(root, helperManifest, { kind: "file" });
            const helperRoot = path.dirname(helperManifest);
            const helperKey = path.relative(root, helperRoot).split(path.sep).join("/");
            const gtk = JSON.parse(await readFile(gtkManifest, "utf8"));
            const helper = JSON.parse(await readFile(helperManifest, "utf8"));
            if (gtk.name !== dependency.name || gtk.version !== dependency.version
                || helper.name !== "@mapbox/node-pre-gyp" || !helperKey.endsWith("node_modules/@mapbox/node-pre-gyp")
                || helper.version !== lock.packages[helperKey]?.version) {
                throw new Error("El instalador o su dependencia no coinciden con el lock privado.");
            }
            const bin = typeof helper.bin === "string" ? helper.bin : helper.bin?.["node-pre-gyp"];
            const helperBin = path.resolve(helperRoot, bin);
            if (!isInsideDirectory(helperRoot, helperBin)) { throw new Error("El ejecutable del instalador sale de su paquete."); }
            await inspectManagedPath(root, helperBin, { kind: "file" });
            checkGuiCancellation(signal);
            requireProcessSuccess(await this.process.run(runtime.executable, [helperBin, "install",
                "--fallback-to-build=false", "--build-from-source=false", "--runtime=node",
                `--target=${runtime.version}`, `--target_arch=${runtime.arch}`],
            { cwd: gtkRoot, signal, timeoutMs: this.timeoutMs }), "CLRS_GUI_DEP_INSTALL_FAILED");
        } catch (error) {
            checkGuiCancellation(signal);
            if (error instanceof GuiDependencyError) { throw error; }
            throw new GuiDependencyError("CLRS_GUI_DEP_INSTALL_FAILED", error);
        }
    }
}
