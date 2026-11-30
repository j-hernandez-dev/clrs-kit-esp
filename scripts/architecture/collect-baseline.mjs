import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const [command, flag, snapshotFile, ...other] = process.argv.slice(2);
const sections = {
    graph: async () => (await import("./module-graph.mjs")).collectModuleGraph(root),
    contracts: async () => (await import("./public-contracts.mjs")).collectPublicContracts(root),
    metrics: async () => (await import("./measure-baseline.mjs")).measureBaseline(root)
};

const check = command === "contracts" && ["--check", "--check-release"].includes(flag) &&
    snapshotFile && other.length === 0;
if (!Object.hasOwn(sections, command) || (flag !== undefined && !check)) {
    console.error("Uso: node scripts/architecture/collect-baseline.mjs graph|contracts|metrics");
    console.error("     node scripts/architecture/collect-baseline.mjs contracts --check <snapshot.json>");
    console.error("     node scripts/architecture/collect-baseline.mjs contracts --check-release <snapshot.json>");
    process.exitCode = 1;
} else {
    const report = await sections[command]();
    if (check) {
        const snapshot = JSON.parse(await readFile(path.resolve(snapshotFile), "utf8"));
        if (flag === "--check-release") {
            const version = report.extension.version;
            await verifyReleaseVersion(version);
            // Se excluye únicamente la versión de la extensión, no las del
            // protocolo, los snapshots, el lenguaje ni el formato de suites.
            snapshot.extension.version = version;
        }
        assert.deepEqual(JSON.parse(JSON.stringify(report)), snapshot);
        console.log(flag === "--check-release"
            ? "Los contratos públicos coinciden con la línea base salvo la versión sincronizada de la extensión."
            : "Los contratos seleccionados coinciden con la línea base.");
    } else {
        console.log(JSON.stringify(report, null, 2));
    }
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
