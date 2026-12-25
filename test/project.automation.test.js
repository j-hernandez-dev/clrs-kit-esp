import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
    createCliJavaScriptProjectDescriptor,
    createPortableJavaScriptProjectDescriptor
} from "../src/compiler/export/JavaScriptProjectDescriptor.js";
import { NODE_GTK_RUNTIME_DEPENDENCY } from "../src/standard-library/gui/GuiContract.js";

const at = file => new URL(`../${file}`, import.meta.url);
const read = file => readFileSync(at(file), "utf8").replaceAll("\r\n", "\n");
const list = (folder, extension) => readdirSync(at(folder), { recursive: true })
    .map(file => `${folder}/${file.replaceAll("\\", "/")}`)
    .filter(file => file.endsWith(extension));

const manifest = JSON.parse(read("package.json"));
const { scripts } = manifest;
const workflow = read(".github/workflows/integral-corpus.yml");
// Los trabajos opcionales van después de los que se ejecutan en cada envío.
const [automatic, optional] = workflow.split(/^(?= {2}gui-native:$)/mu);

/** Órdenes a las que llega un texto como `npm run a && npm run b`, con sus `pre` y `post`. */
function ordersOf(text) {
    return text.split("&&").map(order => order.trim()).flatMap(order => {
        const [, name] = /^npm run ([\w:-]+)/u.exec(order) ?? [];

        return name == null
            ? [order]
            : [`pre${name}`, name, `post${name}`].flatMap(item => scripts[item] == null ? [] : ordersOf(scripts[item]));
    });
}

const release = ordersOf("npm run release:check");

test("la integración continua comprueba lo mismo que release:check, en los tres sistemas", () => {
    const steps = [...automatic.matchAll(/^ +run: (?:\$\{\{ env\.DISPLAY_SERVER \}\} )?(.+)$/gmu)]
        .flatMap(([, orders]) => ordersOf(orders));

    assert.ok(release.length >= 8);
    assert.deepEqual(release.filter(order => !steps.includes(order)), []);
    assert.ok(steps.includes("node scripts/package-vsix.mjs") && steps.includes(scripts["release:verify-vsix"]));

    for (const system of ["windows-latest", "ubuntu-latest", "macos-latest"]) {
        assert.match(automatic, new RegExp(`(?:- |os: )${system}`, "u"), system);
    }
    assert.match(automatic, new RegExp(`node: \\[${NODE_GTK_RUNTIME_DEPENDENCY.supportedNodeMajors.join(", ")}\\]`, "u"));
});

test("un paso que falla no impide ver el resultado de los demás", () => {
    const checks = automatic.split(/^ {6}- /mu).filter(step => /npm run (?:check|lint|test|build)/u.test(step));

    // El primero de cada trabajo sólo necesita las dependencias instaladas.
    const conditions = checks.map(step => /^ +if: (.+)$/mu.exec(step)?.[1] ?? "");
    assert.equal(checks.length, 7);
    assert.deepEqual(conditions.map(condition => condition.includes("!cancelled()")),
        [false, true, true, false, true, true, true]);
});

test("test:unit ejecuta todas las pruebas, sin una lista que mantener", () => {
    assert.equal(scripts["test:unit"], 'node --test "test/*.test.js"');

    // Una prueba en otra carpeta no se ejecutaría: sólo están aparte las de VS Code.
    assert.match(read(".vscode-test.mjs"), /test\/extension\//u);
    assert.deepEqual(list("test", ".test.js").filter(file => path.posix.dirname(file) !== "test"),
        ["test/extension/extension.test.js"]);
});

test("cada archivo y cada comando que se nombran existen", () => {
    const exported = [createCliJavaScriptProjectDescriptor, createPortableJavaScriptProjectDescriptor]
        .flatMap(describe => Object.keys(describe(path.resolve("Programa.clrs")).manifest.scripts));
    const texts = { "package.json": Object.values(scripts).join("\n"), workflow };

    // La página de la 2.0.4 cuenta cómo era entonces.
    for (const file of ["README.md", ...list("docs", ".md")]) {
        if (file !== "docs/architecture/baseline-2.0.4.md") {
            texts[file] = read(file);
        }
    }

    const missing = Object.entries(texts).flatMap(([file, text]) => {
        const names = [...text.matchAll(
            /npm run ([a-z][\w-]*(?::[a-z][\w-]*)*)|`((?:bench|build|check|package|release|report|test|typecheck|write):[a-z][\w:-]*)`/gu
        )].map(([, ordered, named]) => ordered ?? named);
        const files = [...text.matchAll(/(?<![\w./-])(?:scripts|test)\/[\w./-]+\.(?:js|mjs)\b/gu)].map(([name]) => name);

        return [
            ...names.filter(name => scripts[name] == null && !exported.includes(name)),
            ...files.filter(name => !existsSync(at(name)))
        ].map(name => `${file}: ${name}`);
    });

    assert.deepEqual([...new Set(missing)], []);
});

test("los enlaces de la documentación llevan a archivos que existen", () => {
    const broken = ["README.md", ...list("docs", ".md")].flatMap(file => {
        // Lo que está en un bloque de código es un ejemplo, no un enlace.
        const text = read(file).replace(/^```.*?^```$/gmsu, "");

        return [...text.matchAll(/\]\((?![a-z]+:|#)([^)\s#]+)/gu)]
            .map(([, target]) => path.posix.join(path.posix.dirname(file), target))
            .filter(target => !existsSync(at(target)))
            .map(target => `${file}: ${target}`);
    });

    assert.deepEqual(broken, []);
});

test("los ensayos con red, GTK, un navegador o binarios reales sólo se ejecutan a petición", () => {
    assert.doesNotMatch(release.join("\n"), /validate-|scripts\/diagram\/verify-|verify-webview-render/u);
    assert.doesNotMatch(automatic, /validate-|:native/u);
    assert.equal([...optional.matchAll(/^ {4}if: github\.event_name == 'workflow_dispatch' && inputs\.\w+$/gmu)].length,
        [...optional.matchAll(/^ {4}runs-on:/gmu)].length);
});

test("todos los documentos declaran la misma versión", () => {
    const lockfile = JSON.parse(read("package-lock.json"));
    const { version } = manifest;

    assert.deepEqual([lockfile.version, lockfile.packages[""].version], [version, version]);
    assert.ok(read("README.md").includes(`Estado actual (versión ${version})`));
    assert.ok(read("docs/README.md").includes(`| Versión | **${version}** |`));
    assert.equal(/^## \[(\d[\d.]*)\] - /mu.exec(read("CHANGELOG.md"))?.[1], version);
});
