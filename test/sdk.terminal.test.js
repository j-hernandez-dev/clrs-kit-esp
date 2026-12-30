import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Lo que escribe el comando de la 3.0.0, que es lo que tiene que escribir `clrs`. Con él lo compara `sdk/clrs/tests/command.rs`.
test("el comando de la 3.0.0 sigue escribiendo lo que está guardado", () => {
    const script = fileURLToPath(new URL("../scripts/sdk/update-terminal.mjs", import.meta.url));
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });

    assert.equal(status, 0, stdout + stderr);
});
