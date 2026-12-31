import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MEM } from "./support/MemoryPrograms.js";
import { runProgram as run } from "./support/SdkPrograms.js";

test("los fragmentos de memoria escriben programas que funcionan", async () => {
    const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
    const path = "./extension/snippets/clrs-memory.code-snippets";
    const snippets = read(path.slice(2));
    /** Lo que queda al aceptar lo que propone cada campo. */
    const expand = name => {
        let text = snippets[name].body.join("\n").replaceAll("\t", "    ").replace(/\$\{\d+\|([^,|]+)[^|]*\|\}/gu, "$1");

        while (/\$\{\d+(?::[^${}]*)?\}/u.test(text)) { text = text.replace(/\$\{\d+(?::([^${}]*))?\}/gu, (_, value = "") => value); }

        return text;
    };
    const indent = text => text.split("\n").map(line => line === "" ? "" : `    ${line}`).join("\n");

    assert.ok(read("package.json").contributes.snippets.some(item => item.path === path));
    assert.deepEqual(Object.values(snippets).map(({ prefix }) => prefix),
        ["estructura", "metodo", "recorrerlista", "recorrerprestada", "listaenlazada", "listapropiedad"]);

    const manual = await run(`${MEM}${expand("Lista Enlazada")}\n${expand("Método")}\nPrincipal()\n    lista = Anteponer(Anteponer(NULO, 2), 1)\n${indent(expand("Recorrer Lista"))}\n    lista.Mostrar()\n    LiberarLista(lista)\n    escribir MemoriaEnUso()\n`);
    const owned = await run(`${MEM}${expand("Lista con Propiedad")}\nPrincipal()\n    lista = NULO\n    para i = 1 hasta 2\n        lista = Anteponer(Transferir(lista), i)\n${indent(expand("Recorrer Lista Prestada"))}\n`);
    const structure = await run(`${MEM}${expand("Estructura")}\nescribir Tamano(Nodo)\n`);

    assert.deepEqual([manual.output, manual.errors], [["1", "2", "1", "0"], []]);
    assert.deepEqual([owned.output, owned.errors], [["2", "1"], []]);
    assert.deepEqual([structure.output, structure.errors], [["16"], []]);
});
