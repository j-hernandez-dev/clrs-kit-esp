// Pasa las pruebas del analizador de complejidad: las que usan `src/complex`,
// directamente o a través de un módulo de `test/support`, y las de su informe.
//
// Uso:
//   node scripts/complexity/run-tests.mjs [--list] [opciones de node --test]
//
// `--list` sólo escribe los archivos, uno por línea.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const analyzer = join(root, "src", "complex");
const tests = join(root, "test");
const visited = new Map();

/** El archivo llega al analizador sin salir de `test/`. */
function usesAnalyzer(file) {
    if (!visited.has(file)) {
        visited.set(file, false);
        visited.set(file, importsOf(file).some(target =>
            target.startsWith(analyzer) || target.startsWith(tests) && usesAnalyzer(target)
        ));
    }

    return visited.get(file);
}

function importsOf(file) {
    return [...readFileSync(file, "utf8").matchAll(/(?:from|import\()\s*["'](\.[^"']+)["']/gu)]
        .map(([, target]) => resolve(dirname(file), target))
        .filter(target => target.endsWith(".js") && existsSync(target));
}

const files = readdirSync(tests)
    .filter(name => name.endsWith(".test.js"))
    .filter(name => /^(?:asymptotic|complexity|report)\./u.test(name) || usesAnalyzer(join(tests, name)))
    .map(name => join(tests, name))
    .map(file => relative(root, file).replaceAll("\\", "/"));
const options = process.argv.slice(2);

if (options.includes("--list")) {
    console.log(files.join("\n"));
} else {
    const { status } = spawnSync(process.execPath, ["--test", ...options, ...files], {
        cwd: root, stdio: "inherit"
    });

    process.exitCode = status ?? 1;
}
