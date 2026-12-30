// Prepara lo que acompaña a los paquetes de una versión de CLRS SDK: sus sumas, el texto de la publicación y, si se pide, la página de descarga.
//
// Uso:
//   node scripts/sdk/prepare-release.mjs <carpeta con los paquetes> [--output dist/descarga] [--tag sdk-v4.0.0-beta.1] [--page plantilla.html]
//
// En la carpeta tienen que estar los dos paquetes que crea `package-sdk.mjs`, con sus `.sha256`. Ahí deja `SHA256SUMS`, y en la de salida,
// `publicacion.md`. Con `--page` rellena además esa plantilla, que no está en el repositorio. Con `--tag` comprueba además que la etiqueta sea la de esta versión.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { describeSum } from "./Checksums.mjs";
import { describeRelease, fill, largestPicture, PACKAGES, tagOf } from "./DownloadPage.mjs";

const SDK = fileURLToPath(new URL("../../sdk/", import.meta.url));
const { values: options, positionals: [folder] } = parseArgs({
    allowPositionals: true,
    options: {
        output: { type: "string", default: fileURLToPath(new URL("../../dist/descarga", import.meta.url)) }, tag: { type: "string" }, page: { type: "string" }
    }
});

if (folder == null) {
    console.error("Falta la carpeta con los paquetes.");
    process.exit(2);
}

const version = /^version = "(.+)"$/mu.exec(readFileSync(path.join(SDK, "Cargo.toml"), "utf8"))[1];

if (options.tag != null && options.tag !== tagOf(version)) {
    console.error(`La etiqueta es ${options.tag}, y la de esta versión es ${tagOf(version)}.`);
    process.exit(1);
}

const data = describeRelease(version, folder, new Date());

mkdirSync(options.output, { recursive: true });
if (options.page != null) {
    writeFileSync(path.join(options.output, "index.html"), fill(readFileSync(options.page, "utf8"), data));
    writeFileSync(path.join(options.output, "clrs.png"), largestPicture(readFileSync(path.join(SDK, "clrs/icono/clrs.ico"))));
}
writeFileSync(path.join(options.output, "publicacion.md"), fill(readFileSync(path.join(SDK, "descarga/publicacion.md"), "utf8"), data));
writeFileSync(path.join(folder, "SHA256SUMS"), Object.keys(PACKAGES).map(system => describeSum(data[`${system}.suma`], data[`${system}.nombre`])).join(""));
console.log(`CLRS SDK ${version}: ${options.output}`);
