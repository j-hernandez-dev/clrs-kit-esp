import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const [command, flag, snapshotFile, ...other] = process.argv.slice(2);
const sections = {
    graph: async () => (await import("./module-graph.mjs")).collectModuleGraph(root),
    contracts: async () => (await import("./public-contracts.mjs")).collectPublicContracts(root),
    metrics: async () => (await import("./measure-baseline.mjs")).measureBaseline(root)
};
const withSnapshot = command === "contracts" && ["--check-release", "--write"].includes(flag) &&
    snapshotFile && other.length === 0;

if (!Object.hasOwn(sections, command) || (flag !== undefined && !withSnapshot)) {
    console.error("Uso: node scripts/architecture/collect-baseline.mjs graph|contracts|metrics");
    console.error("     node scripts/architecture/collect-baseline.mjs contracts --check-release <snapshot.json>");
    console.error("     node scripts/architecture/collect-baseline.mjs contracts --write <snapshot.json>");
    process.exitCode = 1;
} else {
    const report = JSON.parse(JSON.stringify(await sections[command]()));

    if (flag === "--check-release") {
        await checkRelease(report);
    } else if (flag === "--write") {
        await writeFile(path.resolve(snapshotFile), JSON.stringify(withoutVersion(report), null, 2) + "\n");
        console.log(`Contratos guardados en ${snapshotFile}.`);
    } else {
        console.log(JSON.stringify(report, null, 2));
    }
}

async function checkRelease(report) {
    await verifyReleaseVersion(report.extension.version);

    try {
        assert.deepEqual(withoutVersion(report), JSON.parse(await readFile(path.resolve(snapshotFile), "utf8")));
    } catch (error) {
        if (!(error instanceof assert.AssertionError)) {
            throw error;
        }

        console.error(error.message);
        console.error("\nUn contrato público cambió: + es lo actual y - lo registrado. Si es a propósito, anótalo en");
        console.error("CHANGELOG.md y ejecuta `npm run write:release-contracts`.");
        process.exitCode = 1;
        return;
    }

    console.log("Los contratos públicos coinciden con los registrados y las versiones están sincronizadas.");
}

/** La versión de la extensión cambia en cada publicación; su sincronía se comprueba aparte. */
function withoutVersion(report) {
    const { version, ...extension } = report.extension;

    return { ...report, extension };
}

async function verifyReleaseVersion(version) {
    const [lockText, readme, changelog] = await Promise.all(
        ["package-lock.json", "README.md", "CHANGELOG.md"].map(file => readFile(path.join(root, file), "utf8"))
    );
    const lock = JSON.parse(lockText);
    assert.equal(lock.version, version, "Versión global del lockfile no sincronizada.");
    assert.equal(lock.packages?.[""]?.version, version, "Versión raíz del lockfile no sincronizada.");
    assert.equal(readme.match(/^# .*Estado actual \(versión ([\d.]+)\)/mu)?.[1], version, "Versión del README no sincronizada.");
    assert.equal(changelog.match(/^## \[([\d.]+)\] - \d{4}-\d{2}-\d{2}$/mu)?.[1], version, "Versión del changelog no sincronizada.");
}
