import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** La suma SHA-256 de un archivo: sirve para comprobar que una descarga llegó entera y es la que se publicó. */
export function sumOf(file) {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Una línea como las que entiende `sha256sum --check`. */
export function describeSum(sum, name) {
    return `${sum}  ${name}\n`;
}

/** @returns {Map<string, string>} la suma de cada archivo, por su nombre */
export function readSums(text) {
    return new Map([...text.matchAll(/^([0-9a-f]{64}) [ *](.+?)\r?$/gmu)].map(([, sum, name]) => [name, sum]));
}
