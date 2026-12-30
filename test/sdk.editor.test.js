import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Lo que ve el editor de la 3.0.0, que es lo que tiene que contestar `clrs lsp`. Con él lo compara `sdk/pruebas/tests/editor.rs`.
test("el editor de la 3.0.0 sigue respondiendo lo que está guardado", () => {
    const script = fileURLToPath(new URL("../scripts/sdk/update-editor.mjs", import.meta.url));
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });

    assert.equal(status, 0, stdout + stderr);
});
