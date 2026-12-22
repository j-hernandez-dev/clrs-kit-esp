/**
 * Genera, desde `resources/icons/source`, todo lo que la extensión usa:
 *
 * - `src/icons/IconCatalog.js`: los trazos, para los Webviews;
 * - `resources/icons/light` y `dark`: archivos con color fijo, para los
 *   comandos, menús y vistas nativas de VS Code, que no heredan el color.
 *
 * Un icono que no cumple las reglas del banco detiene la generación.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const iconsDirectory = path.join(root, "resources", "icons");
const sourceDirectory = path.join(iconsDirectory, "source");
const catalogPath = path.join(root, "src", "icons", "IconCatalog.js");

/** Los colores de los iconos de VS Code en temas claros y oscuros. */
const NATIVE_COLORS = Object.freeze({ light: "#424242", dark: "#C5C5C5" });
const ROOT_ATTRIBUTES = Object.freeze({
    xmlns: "http://www.w3.org/2000/svg",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-linecap": "round",
    "stroke-linejoin": "round"
});
const SHAPE_ATTRIBUTES = Object.freeze({
    path: ["d"],
    circle: ["cx", "cy", "r"],
    rect: ["x", "y", "width", "height", "rx"]
});
const PAINT_ATTRIBUTES = Object.freeze(["fill", "stroke"]);
const PAINT_VALUES = Object.freeze(["currentColor", "none"]);

/** Lee un SVG del banco y devuelve sus figuras, o explica qué no cumple. */
export function parseIcon(name, svg) {
    const fail = reason => { throw new Error(`Icono «${name}»: ${reason}`); };

    if (!/^[a-z]+(?:-[a-z]+)*$/u.test(name)) { fail("el nombre va en inglés, en minúsculas y con guiones."); }
    const match = svg.trim().match(/^<svg\s([^<>]*)>([\s\S]*)<\/svg>$/u);
    if (!match) { fail("debe contener un único elemento <svg>."); }

    const attributes = readAttributes(match[1], fail);
    for (const key of new Set([...Object.keys(ROOT_ATTRIBUTES), ...Object.keys(attributes)])) {
        if (attributes[key] !== ROOT_ATTRIBUTES[key]) {
            fail(ROOT_ATTRIBUTES[key] == null
                ? `sobra el atributo ${key} en <svg>.`
                : `<svg> debe llevar ${key}="${ROOT_ATTRIBUTES[key]}".`);
        }
    }

    const shapes = [];
    const rest = match[2].replace(/<([a-z]+)\s([^<>]*?)\/>/gu, (_, tag, text) => {
        if (!Object.hasOwn(SHAPE_ATTRIBUTES, tag)) { fail(`no se admite <${tag}>.`); }
        const shape = readAttributes(text, fail);
        for (const [key, value] of Object.entries(shape)) {
            if (PAINT_ATTRIBUTES.includes(key)) {
                if (!PAINT_VALUES.includes(value)) { fail(`${key} sólo puede ser currentColor o none.`); }
            } else if (!SHAPE_ATTRIBUTES[tag].includes(key)) {
                fail(`no se admite el atributo ${key} en <${tag}>.`);
            }
        }
        shapes.push([tag, shape]);
        return "";
    });

    if (rest.trim() !== "") { fail(`contenido no admitido: ${rest.trim().slice(0, 40)}`); }
    if (shapes.length === 0) { fail("no tiene figuras."); }
    return shapes;
}

/** Ruta relativa a la raíz y contenido de cada archivo que se genera. */
export async function createIconFiles() {
    const files = new Map();
    const catalog = [];
    const names = (await readdir(sourceDirectory)).filter(file => file.endsWith(".svg")).sort();

    for (const file of names) {
        const name = path.basename(file, ".svg");
        const svg = (await readFile(path.join(sourceDirectory, file), "utf8")).replaceAll("\r\n", "\n");
        catalog.push([name, parseIcon(name, svg)]);
        for (const [theme, color] of Object.entries(NATIVE_COLORS)) {
            files.set(`resources/icons/${theme}/${file}`, svg.replaceAll("currentColor", color));
        }
    }

    files.set("src/icons/IconCatalog.js", formatCatalog(catalog));
    return files;
}

function formatCatalog(catalog) {
    const entries = catalog.map(([name, shapes]) =>
        `    ${JSON.stringify(name)}: [\n${shapes.map(shape => `        ${JSON.stringify(shape)}`).join(",\n")}\n    ]`);

    return "// Generado por `npm run build:icons` desde resources/icons/source. No se edita a mano.\n" +
        "// Cada figura es [elemento, atributos] en una cuadrícula de 16 × 16.\n" +
        `export const ICONS = Object.freeze({\n${entries.join(",\n")}\n});\n`;
}

function readAttributes(text, fail) {
    const attributes = {};
    const rest = text.replace(/([a-zA-Z-]+)="([^"]*)"/gu, (_, key, value) => {
        attributes[key] = value;
        return "";
    });
    if (rest.trim() !== "") { fail(`atributos mal escritos: ${rest.trim()}`); }
    return attributes;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const files = await createIconFiles();
    for (const theme of Object.keys(NATIVE_COLORS)) {
        await rm(path.join(iconsDirectory, theme), { recursive: true, force: true });
        await mkdir(path.join(iconsDirectory, theme), { recursive: true });
    }
    await mkdir(path.dirname(catalogPath), { recursive: true });
    for (const [file, content] of files) { await writeFile(path.join(root, file), content, "utf8"); }
    console.log(`Banco de iconos: ${(files.size - 1) / 2} iconos generados.`);
}
