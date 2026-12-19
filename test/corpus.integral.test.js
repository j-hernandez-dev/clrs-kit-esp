import assert from "node:assert/strict";
import {
    access,
    readFile
} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
    fileURLToPath
} from "node:url";

const projectRoot = path.resolve(
    fileURLToPath(
        new URL("..", import.meta.url)
    )
);
const requiredCategories = [
    "parser-semantics",
    "document-analysis",
    "execution",
    "testing",
    "comparison",
    "debugging",
    "coverage",
    "quick-actions",
    "call-hierarchy",
    "broker95",
    "diagram",
    "array-literals",
    "gui",
    "cli-export-architecture",
    "portable-export",
    "multiplatform",
    "module-boundaries",
    "workspace-trust",
    "activation-lifecycle"
];

test("el manifiesto del corpus integral cubre todas las áreas obligatorias", async () => {
    const corpus = await json(
        "test/fixtures/integral-corpus.v1.json"
    );

    assert.equal(corpus.version, 1);
    assert.deepEqual(
        corpus.categories.map(
            category => category.id
        ),
        requiredCategories
    );

    const referencedTests = new Set();

    for (const category of corpus.categories) {
        assert.match(
            category.name,
            /\S/u
        );
        assert.ok(
            category.tests.length > 0,
            `${category.id} debe declarar al menos una prueba.`
        );

        for (const relativePath of category.tests) {
            assert.match(
                relativePath,
                /^test\/[a-z0-9.-]+\.test\.js$/u
            );
            assert.equal(
                referencedTests.has(relativePath),
                false,
                `${relativePath} no debe duplicarse en la matriz.`
            );
            referencedTests.add(relativePath);
            await access(
                path.join(
                    projectRoot,
                    ...relativePath.split("/")
                )
            );
        }
    }
});

test("el cierre incluye el contrato de precisión y las suites de análisis", async () => {
    const { scripts } = await json("package.json");

    assert.match(scripts["test:all"], /(?:^| && )npm run test:unit(?:$| && )/u);
    assert.match(scripts["test:unit"], /(?:^| && )npm run test:complexity(?:$| && )/u);
    const suite = scripts["test:complexity"].split(" ");
    for (const file of [
        "asymptotic.oracle", "complexity.precision", "complexity.quality", "complexity.reference", "complexity.variants",
        "complexity.differential", "complexity.domain", "complexity.empirical", "complexity.metamorphic",
        "complexity.normalization", "complexity.references", "complexity.mutations", "complexity.evaluation",
        "complexity.library", "complexity.relational", "complexity.invariants", "complexity.transitions",
        "complexity.summation", "complexity.multivariate", "complexity.structural", "complexity.witnesses", "complexity.calls", "complexity.recurrences", "complexity.amortized", "complexity.states", "complexity.combinatorics",
        "complexity.validation", "recurrence.scenario",
        "recursive.scenarios", "loop.trajectory"
    ]) {
        assert.ok(suite.includes(`test/${file}.test.js`), file);
    }
});

test("el cierre de release ejecuta el corpus integral y conserva versiones alineadas", async () => {
    const [
        manifest,
        lockfile,
        readme,
        technicalIndex,
        changelog
    ] = await Promise.all([
        json("package.json"),
        json("package-lock.json"),
        source("README.md"),
        source("docs/README.md"),
        source("CHANGELOG.md")
    ]);

    assert.equal(
        manifest.scripts["test:corpus:integrity"],
        "node --test test/corpus.integral.test.js test/array.literal.corpus.test.js test/platform.regression.test.js test/gui.corpus.test.js test/cli.export.architecture.test.js test/cli.export.profile.test.js test/cli.manifest.test.js test/cli.export.transaction.test.js test/cli.lock.validation.test.js test/javascript.export.presentation.test.js test/cli.export.corpus.test.js test/cli.export.install.test.js test/cli.export.build.test.js test/cli.export.documentation.test.js test/portable.export.corpus.test.js"
    );
    assert.equal(
        manifest.scripts["test:corpus"],
        "npm run test:corpus:integrity && npm run test:broker95:learning && npm run test:all"
    );
    assert.equal(
        manifest.scripts["release:check"],
        "npm run check:release-contracts && npm run test:corpus"
    );
    assert.match(manifest.scripts["check:release-contracts"], /contracts --check-release docs\/architecture\/baselines\/2\.0\.4\.contracts\.json/u);
    assert.equal(manifest.scripts["prepackage:vsix"], "npm run release:check");
    assert.equal(manifest.scripts["postpackage:vsix"], "npm run release:verify-vsix");
    assert.equal(manifest.scripts["release:verify-vsix"], "node scripts/architecture/verify-installed-vsix.mjs");
    assert.match(
        manifest.scripts["test:all"],
        /(?:^| && )npm run check:architecture(?:$| && )/u
    );
    assert.match(manifest.scripts["check:architecture"], /node scripts\/architecture\/check-boundaries\.mjs/u);
    assert.match(manifest.scripts["check:architecture"], /node --test test\/architecture\.boundaries\.test\.js/u);
    assert.match(manifest.scripts["check:architecture"], /npm run typecheck:contracts/u);
    assert.match(manifest.scripts["test:all"], /(?:^| && )npm run test:trust(?:$| && )/u);
    assert.match(manifest.scripts["test:all"], /(?:^| && )npm run test:extension:trust(?:$| && )/u);
    assert.match(manifest.scripts["pretest:unit"], /test\/extension\.lifecycle\.test\.js/u);
    assert.match(manifest.scripts["pretest:unit"], /test\/document\.analysis\.service\.test\.js/u);
    assert.match(manifest.scripts["pretest:unit"], /test\/process\.architecture\.test\.js/u);
    assert.match(manifest.scripts["pretest:unit"], /test\/portable\.manifest\.lock\.test\.js/u);
    assert.match(manifest.scripts["pretest:unit"], /test\/bootstrap\.generator\.test\.js/u);
    assert.equal(
        lockfile.version,
        manifest.version
    );
    assert.equal(
        lockfile.packages[""].version,
        manifest.version
    );
    assert.match(
        readme,
        new RegExp(
            `Estado actual \\(versión ${escapeRegExp(manifest.version)}\\)`,
            "u"
        )
    );
    assert.match(
        technicalIndex,
        new RegExp(
            `\\| Versión \\| \\*\\*${escapeRegExp(manifest.version)}\\*\\* \\|`,
            "u"
        )
    );
    assert.match(
        changelog,
        new RegExp(
            `^## \\[${escapeRegExp(manifest.version)}\\] - `,
            "mu"
        )
    );
});

test("la automatización declara la matriz Windows, Linux y macOS", async () => {
    const workflow = await source(
        ".github/workflows/integral-corpus.yml"
    );

    for (
        const operatingSystem
        of [
            "windows-latest",
            "ubuntu-latest",
            "macos-latest"
        ]
    ) {
        assert.match(
            workflow,
            new RegExp(
                `- ${escapeRegExp(operatingSystem)}`,
                "u"
            )
        );
    }

    assert.match(
        workflow,
        /npm run release:check/u
    );
    assert.match(workflow, /node scripts\/package-vsix\.mjs/u);
    assert.match(workflow, /xvfb-run -a npm run release:verify-vsix/u);
    assert.match(workflow, /npm run release:verify-vsix/u);
});

async function json(relativePath) {
    return JSON.parse(
        await source(relativePath)
    );
}

function source(relativePath) {
    return readFile(
        path.join(
            projectRoot,
            ...relativePath.split("/")
        ),
        "utf8"
    );
}

function escapeRegExp(value) {
    return String(value).replace(
        /[.*+?^${}()|[\]\\]/gu,
        "\\$&"
    );
}
