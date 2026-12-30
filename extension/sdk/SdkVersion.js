/**
 * La primera versión de CLRS SDK que sirve. También valen las siguientes de su serie:
 * VS Code actualiza la extensión sola, y el SDK lo actualiza cada persona.
 */
export const MINIMUM_SDK_VERSION = "4.0.0-beta.1";

const SHAPE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;

/** @returns {{ numbers: number[], preview: string[] }|null} */
function read(version) {
    const [, major, minor, patch, preview] = SHAPE.exec(version) ?? [];

    return major == null ? null : { numbers: [major, minor, patch].map(Number), preview: preview?.split(".") ?? [] };
}

/** Negativo si la primera es anterior, positivo si es posterior y 0 si son la misma. */
export function compareVersions(left, right) {
    const [a, b] = [read(left), read(right)];

    for (const [index, number] of a.numbers.entries()) {
        if (number !== b.numbers[index]) { return number - b.numbers[index]; }
    }

    // Una versión previa es anterior a la definitiva.
    if (a.preview.length === 0 || b.preview.length === 0) { return b.preview.length - a.preview.length; }

    for (let index = 0; index < Math.max(a.preview.length, b.preview.length); index += 1) {
        const order = comparePart(a.preview[index], b.preview[index]);

        if (order !== 0) { return order; }
    }

    return 0;
}

/** Los números se ordenan por su valor y van antes que las palabras. Si falta una parte, es anterior. */
function comparePart(left, right) {
    if (left === right) { return 0; }
    if (left == null || right == null) { return left == null ? -1 : 1; }

    const [a, b] = [left, right].map(part => /^\d+$/u.test(part) ? Number(part) : null);

    if (a != null && b != null) { return a - b; }
    if (a != null || b != null) { return a == null ? 1 : -1; }

    return left < right ? -1 : 1;
}

/** @returns {"supported"|"old"|"new"} si sirve o, si no, por qué */
export function checkVersion(version, minimum = MINIMUM_SDK_VERSION) {
    if (compareVersions(version, minimum) < 0) { return "old"; }

    return read(version).numbers[0] === read(minimum).numbers[0] ? "supported" : "new";
}

/** La versión que dice `clrs --version`, o null si quien contesta no es CLRS SDK. */
export function readVersion(answer) {
    const version = /^clrs (\S+) \(bytecode \d+\)\s*$/u.exec(answer)?.[1];

    return version != null && read(version) != null ? version : null;
}
