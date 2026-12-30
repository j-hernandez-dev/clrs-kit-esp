// Reúne los avisos de licencia de todo lo que llevan dentro `clrs` y los ejecutables que exporta.
//
// Uso:
//   node scripts/sdk/update-notices.mjs [--check]
//
// Escribe `base.txt`, lo que lleva cualquier ejecutable, y `ventanas.txt`, lo que añaden los que usan ventanas, en
// `sdk/clrs/avisos`. Hay que repetirlo al cambiar una dependencia o la versión de Rust. Con `--check` no escribe nada: dice si
// los guardados son los mismos. `CARGO` y `RUSTC` indican otros que los del PATH.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readApacheLicense, readRustNotices } from "./RustNotices.mjs";

const SDK = fileURLToPath(new URL("../../sdk/", import.meta.url));
const SYSTEMS = ["x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu"];
/** La pieza de la que dependen las ventanas. Lo demás lo usa cualquier ejecutable. */
const WINDOWS = "ventanas";
const ROOT = "clrs";

/** Letras y otros archivos con licencia propia dentro de una dependencia. */
const INSIDE = {
    // De sus letras sólo se usa Hack.
    epaint_default_fonts: [{ name: "Letra Hack", license: "MIT y Bitstream Vera", file: "fonts/Hack-Regular.txt" }]
};

const SEPARATOR = "=".repeat(80);

const packages = new Map();
const base = new Set();
const windows = new Set();

for (const system of SYSTEMS) {
    const { packages: list, resolve } = JSON.parse(execFileSync(
        process.env.CARGO ?? "cargo",
        ["metadata", "--format-version", "1", "--locked", "--filter-platform", system],
        { cwd: SDK, encoding: "utf8", maxBuffer: 1 << 28 }
    ));
    const nodes = new Map(resolve.nodes.map(node => [node.id, node]));

    list.forEach(item => packages.set(item.id, item));

    const idOf = name => list.find(item => item.name === name && item.source === null).id;

    linkedWith(idOf(ROOT), nodes, idOf(WINDOWS)).forEach(id => base.add(id));
    linkedWith(idOf(WINDOWS), nodes).forEach(id => windows.add(id));
}

const sysroot = execFileSync(process.env.RUSTC ?? "rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
const rust = readRustNotices(sysroot);
const apache = readApacheLicense(sysroot);
const own = readFileSync(path.join(SDK, "../LICENSE"), "utf8").trim();
const data = readFileSync(path.join(SDK, "AVISOS.md"), "utf8");
const inter = readFileSync(path.join(SDK, "ventanas/letras/Inter-OFL.txt"), "utf8").trim();
const files = {
    "base.txt": [
        "AVISOS DE LICENCIA\n\nEste programa lleva dentro CLRS VM, la máquina virtual de CLRS, y lo que ella usa. Sus licencias piden " +
        "acompañarlo con estos avisos.\nEl programa que ejecuta es de quien lo escribió.",
        section("CLRS SDK", "MIT", own),
        ...["fdlibm", "Unicode"].map(name => section(name, null, quoted(data, name))),
        ...group([...rust, ...describe(external(base))])
    ],
    "ventanas.txt": [
        "AVISOS DE LICENCIA DE LAS VENTANAS",
        section("Letra Inter", "OFL-1.1", inter),
        ...group(describe(external(windows).filter(item => !base.has(item.id))))
    ]
};
let isSame = true;

for (const [name, sections] of Object.entries(files)) {
    const file = path.join(SDK, ROOT, "avisos", name);
    const text = `${sections.join(`\n\n${SEPARATOR}\n`)}\n\n`;

    if (process.argv.includes("--check")) {
        const isEqual = existsSync(file) && normalized(readFileSync(file, "utf8")) === text;

        isSame &&= isEqual;
        console.log(`${name}: ${isEqual ? "es el mismo" : "CAMBIÓ"}`);
    } else {
        writeFileSync(file, text);
        console.log(`${name}: ${sections.length - 1} avisos, ${Math.round(text.length / 1024)} KB`);
    }
}
if (!isSame) {
    console.error("Vuelve a crearlos con: node scripts/sdk/update-notices.mjs");
    process.exitCode = 1;
}

/** Lo que se enlaza con una pieza en un sistema. Lo que sólo sirve para compilarla no queda dentro. */
function linkedWith(root, nodes, except = null) {
    const found = new Set();
    const pending = [root];

    while (pending.length > 0) {
        const id = pending.pop();

        if (found.has(id) || id === except || packages.get(id).targets.some(({ kind }) => kind.includes("proc-macro"))) { continue; }

        found.add(id);
        pending.push(...nodes.get(id).deps.filter(({ dep_kinds: kinds }) => kinds.some(({ kind }) => kind === null)).map(({ pkg }) => pkg));
    }

    return found;
}

/** Lo que no es nuestro, por su nombre. */
function external(ids) {
    return [...ids].map(id => packages.get(id)).filter(item => item.source !== null)
        .sort((one, other) => one.name.localeCompare(other.name, "en") || one.version.localeCompare(other.version, "en"));
}

function describe(items) {
    return items.flatMap(item => {
        const directory = path.dirname(item.manifest_path);
        const inside = (INSIDE[item.name] ?? []).map(({ name, license, file }) =>
            ({ name, license, text: normalized(readFileSync(path.join(directory, file), "utf8")).trim() }));

        return [{ name: `${item.name} ${item.version}`, license: item.license, text: licenseOf(item, directory) }, ...inside];
    });
}

/** Si se puede elegir entre varias licencias, la MIT, que es la nuestra. */
function licenseOf(item, directory) {
    const candidates = readdirSync(directory).filter(name => /^(licen[cs]e|copying|notice|unlicense)/iu.test(name)).sort();
    const notices = candidates.filter(name => /^notice/iu.test(name));
    // De una que también se ofrece con la GPL se usa la otra.
    const licenses = candidates.filter(name => !notices.includes(name) && !/gpl/iu.test(name));
    const hasMit = /\bMIT\b/u.test(item.license ?? "");
    const mit = hasMit ? licenses.find(name => /mit/iu.test(name)) : undefined;
    // Con «AND» no se elige: valen todas, menos la Apache si está la MIT.
    const chosen = / AND /u.test(item.license ?? "")
        ? licenses.filter(name => mit === undefined || !/apache/iu.test(name))
        : [mit ?? licenses.find(name => !/apache|unlicense|zlib|bsl|bsd/iu.test(name)) ?? licenses[0]].filter(name => name !== undefined);

    if (chosen.length > 0) {
        return [...chosen, ...notices].map(name => normalized(readFileSync(path.join(directory, name), "utf8")).trim()).join("\n\n");
    }

    // Algunas no traen su texto: es el de siempre.
    if (hasMit) {
        const authors = item.authors.map(author => author.replace(/\s*<[^>]*>/u, "")).join(", ");

        return normalized(own).replace(/^Copyright .*$/mu, `Copyright (c) ${authors || `Quienes han hecho ${item.name}`}`);
    }
    if (item.license === "Apache-2.0") { return apache; }
    if (item.license === "BSL-1.0") {
        // No nombra a nadie: vale el de otra que sí lo traiga.
        const other = [...packages.values()].find(({ license, manifest_path: manifest }) =>
            license === item.license && existsSync(path.join(path.dirname(manifest), "LICENSE")));

        if (other !== undefined) { return licenseOf(other, path.dirname(other.manifest_path)); }
    }

    throw new Error(`${item.name} ${item.version} (${item.license}) no trae su licencia.`);
}

/** Junta las que dicen exactamente lo mismo. */
function group(notices) {
    const same = new Map();

    for (const notice of notices) {
        const key = notice.text.replace(/\s+/gu, " ");

        if (!same.has(key)) { same.set(key, []); }
        same.get(key).push(notice);
    }

    return [...same.values()].map(list => section(
        list.map(({ name }) => name).join(", "),
        [...new Set(list.map(({ license }) => license))].join("; "),
        list[0].text
    ));
}

function section(name, license, text) {
    return `${name}${license === null ? "" : `\nLicencia: ${license}`}\n\n${normalized(text)}`;
}

/** Lo que dice AVISOS.md de una de sus partes, sin las marcas de Markdown. */
function quoted(document, title) {
    const start = document.indexOf(`## ${title}`);
    const end = document.indexOf("\n## ", start + 1);

    return document.slice(start, end < 0 ? undefined : end).split(/\r?\n/u)
        .filter(line => line.startsWith(">")).map(line => line.replace(/^> ?/u, "")).join("\n").trim();
}

function normalized(text) {
    return text.replace(/\r\n?/gu, "\n");
}
