import assert from "node:assert/strict";
import {
    existsSync
} from "node:fs";
import {
    readFile
} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
    fileURLToPath
} from "node:url";

import {
    createExtensionConfiguration
} from "../extension/config/ExtensionConfiguration.js";

const projectRoot = path.resolve(
    fileURLToPath(
        new URL("..", import.meta.url)
    )
);

test("las entradas publicadas se resuelven con rutas Windows y POSIX", async () => {
    const manifest = JSON.parse(
        await source("package.json")
    );
    const configuration =
        createExtensionConfiguration();
    const cliSegments =
        configuration.cliEntryRelativePath
            .split("/");

    assert.equal(
        manifest.main,
        "./extension-dist/extension.js"
    );
    assert.equal(
        path.win32.join(
            "C:\\clrs-kit",
            ...cliSegments
        ),
        "C:\\clrs-kit\\extension-dist\\clrs-cli.js"
    );
    assert.equal(
        path.posix.join(
            "/opt/clrs-kit",
            ...cliSegments
        ),
        "/opt/clrs-kit/extension-dist/clrs-cli.js"
    );
});

test("el VSIX contiene todo lo que usa el manifiesto y nada que no se haya pedido", async () => {
    const manifest = JSON.parse(await source("package.json"));
    const published = file => manifest.files.some(entry => {
        const pattern = entry.split("*").map(part => part.replace(/[.+?^${}()|[\]\\]/gu, "\\$&")).join("[^/]*");

        return new RegExp(`^${pattern}(?:/|$)`, "u").test(file);
    });
    const strings = value => typeof value === "string" ? [value]
        : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
    const resources = strings([manifest.icon, manifest.contributes])
        .map(value => value.replace(/^\.\//u, ""))
        .filter(value => /^(?:copilot|extension|frontend|resources)\/\S+\.[\w-]+$/u.test(value));

    assert.ok(resources.length >= 18, String(resources.length));
    for (const file of resources) {
        assert.ok(existsSync(path.join(projectRoot, file)), `No existe ${file}`);
    }
    // Los bundles se generan al compilar.
    for (const file of [...resources, "extension-dist/extension.js", "extension-dist/clrs-cli.js", "frontend/dist/index.html"]) {
        assert.ok(published(file), `No se publica ${file}`);
    }

    // Lo que haya en la raíz o en una carpeta de trabajo no sale por descuido.
    for (const file of [
        ".env", "notas.html", "debug.log", ".gitignore", "maquetas/idea.html", ".runtime/packages/x.dll", ".github/workflows/x.yml",
        "docs/README.md", "test/x.test.js", "scripts/x.mjs", "node_modules/x/index.js", "src/index.js", "frontend/src/App.jsx",
        "extension/extension.js", "extension/getting-started/CLRSExampleProject.js", "resources/icons/source/run.svg"
    ]) {
        assert.ok(!published(file), `Se publicaría ${file}`);
    }

    // `vsce` no admite las dos listas a la vez.
    assert.equal(existsSync(path.join(projectRoot, ".vscodeignore")), false);
    // GTK se instala aparte, cuando hace falta.
    assert.equal({ ...manifest.dependencies, ...manifest.devDependencies }["node-gtk"], undefined);
});

test("el inicio guiado usa recursos remotos independientes del separador local", async () => {
    const media = await Promise.all(
        [
            "create-program.md",
            "run-program.md",
            "open-diagram.md",
            "debug-program.md",
            "create-tests.md"
        ].map(file =>
            source(
                `extension/getting-started/media/${file}`
            )
        )
    );

    for (const markdown of media) {
        assert.match(
            markdown,
            /https:\/\/raw\.githubusercontent\.com\//u
        );
        assert.doesNotMatch(
            markdown,
            /\\/u
        );
    }
});

function source(relativePath) {
    return readFile(
        path.join(
            projectRoot,
            ...relativePath.split("/")
        ),
        "utf8"
    );
}
