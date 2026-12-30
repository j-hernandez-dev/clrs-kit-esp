import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { readSums, sumOf } from "./Checksums.mjs";

const REPOSITORY = "https://github.com/j-hernandez-dev/clrs-kit-esp";
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Cómo se llama el paquete de cada sistema. */
export const PACKAGES = Object.freeze({
    windows: version => `clrs-sdk-${version}-windows-x64.exe`,
    linux: version => `clrs-sdk-${version}-linux-x64.tar.gz`
});

/** La etiqueta de Git con la que se publica una versión. Las de la extensión empiezan por `v`. */
export const tagOf = version => `sdk-v${version}`;

/**
 * Lo que hay que saber de una versión para publicarla.
 *
 * @param {string} version
 * @param {string} folder la carpeta con los dos paquetes, cada uno con su `.sha256` al lado
 * @param {Date} date
 * @returns {Record<string, string>} cada dato, por el nombre con el que se escribe entre llaves
 */
export function describeRelease(version, folder, date) {
    const tag = tagOf(version);
    const data = {
        version, etiqueta: tag, repositorio: REPOSITORY, publicaciones: `${REPOSITORY}/releases`,
        fecha: `${date.getDate()} de ${MONTHS[date.getMonth()]} de ${date.getFullYear()}`
    };

    for (const [system, nameOf] of Object.entries(PACKAGES)) {
        const name = nameOf(version);
        const file = path.join(folder, name);
        const sum = sumOf(file);

        // La suma se calculó al crearlo, en otro equipo: así se sabe si cambió por el camino.
        if (readSums(readFileSync(`${file}.sha256`, "utf8")).get(name) !== sum) {
            throw new Error(`${name} no es el archivo que se creó: su suma es otra.`);
        }
        Object.assign(data, {
            [`${system}.nombre`]: name, [`${system}.carpeta`]: name.replace(/\.(?:exe|tar\.gz)$/u, ""), [`${system}.suma`]: sum,
            [`${system}.enlace`]: `${REPOSITORY}/releases/download/${tag}/${name}`,
            [`${system}.tamaño`]: `${(statSync(file).size / 2 ** 20).toFixed(1).replace(".", ",")} MB`
        });
    }

    return data;
}

/** Rellena una plantilla. Falla si pide algo que no hay. */
export function fill(template, data) {
    return template.replace(/\{\{([^{}]+)\}\}/gu, (_, name) => {
        if (!Object.hasOwn(data, name)) { throw new Error(`No hay ningún dato «${name}».`); }

        return data[name].replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/"/gu, "&quot;");
    });
}

/** El dibujo más grande de un icono de Windows, que es un PNG. */
export function largestPicture(icon) {
    const pictures = Array.from({ length: icon.readUInt16LE(4) }, (_, index) => {
        const entry = 6 + 16 * index;
        const [size, start] = [icon.readUInt32LE(entry + 8), icon.readUInt32LE(entry + 12)];

        return icon.subarray(start, start + size);
    }).filter(picture => picture.readUInt32BE(0) === 0x89504e47);

    return pictures.sort((left, right) => right.readUInt32BE(16) - left.readUInt32BE(16))[0];
}
