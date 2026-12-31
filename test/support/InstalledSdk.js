import { existsSync } from "node:fs";
import path from "node:path";

import { findTestSdk } from "../../scripts/architecture/vscode-test-profile.mjs";

const folder = findTestSdk();
const programIn = name => path.join(folder, process.platform === "win32" ? `${name}.exe` : name);

if (folder === "" || !existsSync(programIn("testkit"))) {
    throw new Error("Las pruebas leen y ejecutan los programas con CLRS SDK. Está en https://github.com/j-hernandez-dev/clrs-sdk. En una carpeta «clrs-sdk» junto a ésta: cargo build -p clrs -p testkit");
}

/**
 * El CLRS SDK con el que se prueba: el de la carpeta que diga `CLRS_SDK` o, si no, el compilado en `clrs-sdk`. `testingProgram` es
 * el de sus propias pruebas, que no se instala.
 */
export const SDK = Object.freeze({ command: programIn("clrs"), testingProgram: programIn("testkit"), folder, version: "4.0.0" });
