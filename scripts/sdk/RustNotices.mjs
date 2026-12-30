// Los avisos de la biblioteca estándar de Rust, que va dentro de cualquier programa hecho con él.
import { readFileSync } from "node:fs";
import path from "node:path";

/** De lo que trae, lo que se enlaza en Windows y en Linux. Lo demás es para compilarla, para probarla o para otros sistemas. */
const LINKED = new Set([
    "adler2", "cfg-if", "gimli", "hashbrown", "libc", "memchr", "miniz_oxide", "object", "rustc-demangle"
]);

const ENTITIES = { "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&amp;": "&" };

/** El texto de la licencia Apache 2.0, para lo que la usa y no lo trae. */
export function readApacheLicense(sysroot) {
    return readFileSync(path.join(sysroot, "share/doc/rust/licenses/Apache-2.0.txt"), "utf8").replace(/\r\n?/gu, "\n").trim();
}

/** @returns {{ name: string, license: string, text: string }[]} */
export function readRustNotices(sysroot) {
    const folder = path.join(sysroot, "share/doc/rust");
    const document = readFileSync(path.join(folder, "COPYRIGHT-library.html"), "utf8");
    const mit = readFileSync(path.join(folder, "licenses/MIT.txt"), "utf8");
    const notices = [{
        name: "Biblioteca estándar de Rust",
        license: "MIT OR Apache-2.0",
        text: withOwner(mit, "The Rust Project Developers (see https://thanks.rust-lang.org)")
    }];

    for (const part of document.split("<h3>📦 ").slice(1)) {
        const [, name, version] = /^(.+)-(\d+\.\d+\.\d+[^<]*)<\/h3>/u.exec(part);

        if (!LINKED.has(name)) { continue; }

        const license = plain(/<b>License:<\/b>([^<]*)/u.exec(part)[1]).trim();
        const texts = [...part.matchAll(/<code>([^<]*)<\/code><\/summary>\s*<pre>\n?([\s\S]*?)<\/pre>/gu)]
            .map(([, file, text]) => ({ file, text: plain(text) }));
        const chosen = texts.find(({ file }) => /mit/iu.test(file)) ?? texts.find(({ file }) => /licen[cs]e/iu.test(file));

        if (chosen === undefined) { throw new Error(`${name} no trae su licencia en los avisos de Rust.`); }
        notices.push({ name: `${name} ${version}`, license, text: chosen.text.replace(/\r\n?/gu, "\n").trim() });
    }

    const missing = [...LINKED].filter(name => !notices.some(notice => notice.name.startsWith(`${name} `)));

    if (missing.length > 0) { throw new Error(`Rust ya no trae ${missing.join(", ")}: revisa la lista.`); }

    return notices;
}

function withOwner(license, owner) {
    const text = license.replace(/\r\n?/gu, "\n").trim();

    return /^Copyright .*$/mu.test(text)
        ? text.replace(/^Copyright .*$/mu, `Copyright (c) ${owner}`)
        : `Copyright (c) ${owner}\n\n${text}`;
}

function plain(html) {
    return html
        .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/giu, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&(?:lt|gt|quot|amp);/gu, entity => ENTITIES[entity]);
}
