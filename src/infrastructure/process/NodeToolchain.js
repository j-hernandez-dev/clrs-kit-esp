import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";

function absoluteSearchDirectories(environment, paths, platform) {
    const envPath = Object.entries(environment).find(([key]) =>
        platform === "win32" ? key.toUpperCase() === "PATH" : key === "PATH")?.[1] ?? "";
    const entries = envPath.split(paths.delimiter).map(entry =>
        platform === "win32" ? entry.replace(/^"(.*)"$/u, "$1") : entry);
    return [...new Set(entries.filter(entry => fullyQualified(entry, paths, platform)))];
}

function fullyQualified(candidate, paths, platform) {
    return paths.isAbsolute(candidate) && (platform !== "win32" || /^[A-Za-z]:[\\/]|^\\\\/u.test(candidate));
}

/** Nunca incluye el cwd ni entradas relativas de PATH en la búsqueda. */
export async function resolveNodeExecutable(command, { environment = process.env, platform = process.platform,
    fileSystem = fs } = {}) {
    const paths = platform === "win32" ? path.win32 : path.posix;
    const windows = platform === "win32";
    if (typeof command !== "string" || command.includes("\0")) {
        throw new TypeError("El comando de Node no es válido.");
    }
    const candidates = fullyQualified(command, paths, platform) ? [command]
        : (windows ? /^node(?:\.exe)?$/iu.test(command) : command === "node")
            ? absoluteSearchDirectories(environment, paths, platform).map(directory =>
                paths.join(directory, windows ? "node.exe" : "node"))
            : [];
    for (const candidate of candidates) {
        try {
            if (windows && paths.extname(candidate).toLowerCase() !== ".exe") { continue; }
            const resolved = await fileSystem.realpath(candidate);
            if (windows && paths.extname(resolved).toLowerCase() !== ".exe") { continue; }
            if (!(await fileSystem.stat(resolved)).isFile()) { continue; }
            await fileSystem.access(resolved, windows ? constants.R_OK : constants.X_OK);
            return resolved;
        } catch { /* Sigue buscando un binario disponible. */ }
    }
    throw new Error("No se encontró un ejecutable Node apto.");
}

/** Busca el CLI JS de npm, nunca un .cmd/.ps1 ni un wrapper de shell. */
export async function resolveNpmCli(executable, environment = process.env, {
    platform = process.platform, fileSystem = fs
} = {}) {
    const paths = platform === "win32" ? path.win32 : path.posix;
    const bin = paths.dirname(executable);
    const candidates = [paths.join(bin, "node_modules/npm/bin/npm-cli.js"),
        paths.resolve(bin, "../lib/node_modules/npm/bin/npm-cli.js")];
    for (const directory of absoluteSearchDirectories(environment, paths, platform)) {
        candidates.push(paths.join(directory, "node_modules/npm/bin/npm-cli.js"));
        if (platform !== "win32") { candidates.push(paths.join(directory, "npm")); }
    }
    for (const candidate of candidates) {
        try {
            const resolved = await fileSystem.realpath(candidate);
            if (paths.basename(resolved) !== "npm-cli.js" || !(await fileSystem.stat(resolved)).isFile()) { continue; }
            await fileSystem.access(resolved, constants.R_OK);
            return resolved;
        } catch { /* Buscar otra instalación pública de npm. */ }
    }
    throw new Error("No se encontró el CLI JavaScript de npm.");
}
