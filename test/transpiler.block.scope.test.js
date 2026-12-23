import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";

function generate(lines) {
    return new JavaScriptGenerator().generate(parseSource(lines.join("\n")).ast);
}

/** Código del usuario sin instrumentación y con los nombres públicos. */
function readable(lines) {
    return generate(lines).userCode
        .split("\n")
        .filter(line => !/^\s*(setRuntimeLocation|recordRuntimeCoverage|registerRuntimeGlobals|enterRuntimeFrame|enterRuntimeBlock|leaveRuntimeBlock)/u.test(line))
        .map(line => line
            .replace(/\$clrs\$[0-9a-z]+\$[a-z]\$([0-9a-f]+)/gu, (_, hex) =>
                hex.match(/../gu).map(code => String.fromCodePoint(parseInt(code, 16))).join(""))
            .replace(/\(setRuntimeLocation_[^,]+(?:, [^,)]+){3}\), /gu, "(")
            .trim())
        .filter(Boolean)
        .join("\n");
}

function run(lines) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: generate(lines).generatedCode,
        encoding: "utf8",
        timeout: 60_000,
        windowsHide: true
    });

    return {
        status: execution.status,
        stdout: execution.stdout.trim().split(/\r?\n/u).filter(Boolean),
        stderr: execution.stderr
    };
}

test("el JavaScript generado no contiene declaraciones var", () => {
    const { generatedCode } = generate([
        "incluir \"clrs.lib.std\"",
        "total = 0",
        "Sumar(A[])",
        "    s = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        s = s + A[i]",
        "    retornar s",
        "Principal()",
        "    B[0] = 1",
        "    total = Sumar(B)",
        "    escribir total"
    ]);

    assert.doesNotMatch(generatedCode, /\bvar\s+\$clrs\$/u);
    assert.doesNotMatch(generatedCode, /for \(var /u);
});

test("la primera asignación declara con let y las demás reasignan", () => {
    const code = readable([
        "x = 1",
        "x = x + 1",
        "si VERDAD",
        "    x = 3",
        "    z = 4",
        "    z = z + 1",
        "escribir x"
    ]);

    assert.equal(code.match(/let x;/gu)?.length, 1);
    assert.equal(code.match(/let z;/gu)?.length, 1);
    assert.match(code, /let x;\nx = 1;\nx = x \+ 1;/u);
    assert.match(code, /if \(.*\) \{\nx = 3;\nlet z;\nz = 4;\nz = z \+ 1;/u);
});

test("la variable de control del para se declara en el ciclo salvo que ya exista", () => {
    const own = readable(["para i = 1 hasta 3", "    escribir i"]);
    const reused = readable(["i = 0", "para i = 1 hasta 3", "    escribir i", "escribir i"]);

    assert.match(own, /^for \(let i = 1;/mu);
    assert.match(reused, /^for \(i = 1;/mu);
    assert.equal(reused.match(/let i;/gu)?.length, 1);
});

test("una escritura en un elemento crea el arreglo al declararlo y lo conserva después", () => {
    const code = readable(["B[0] = 1", "B[1] = 2", "escribir B"]);

    assert.match(code, /let B = cre_array_\w+\(undefined, 1\);\nB\[0\] = 1;/u);
    assert.match(code, /\nB = cre_array_\w+\(B, 1\);\nB\[1\] = 2;/u);
    assert.equal(code.match(/let B/gu)?.length, 1);
});

test("los parámetros y las funciones se reasignan sin declararse otra vez", () => {
    const code = readable(["Doble(n)", "    n = n * 2", "    retornar n", "escribir Doble(4)"]);

    assert.doesNotMatch(code, /let n/u);
    assert.match(code, /n = n \* 2;/u);
});

test("los programas con ámbito de bloque se ejecutan igual que antes", () => {
    assert.deepEqual(run([
        "x = 0",
        "si VERDAD",
        "    x = 2",
        "escribir x",
        "para i = 1 hasta 2",
        "    escribir i",
        "para i = 5 hasta 6",
        "    escribir i",
        "j = 0",
        "para j = 1 hasta 3",
        "    escribir j",
        "escribir j"
    ]).stdout, ["2", "1", "2", "5", "6", "1", "2", "3", "4"]);

    assert.deepEqual(run([
        "total = 5",
        "Sumar()",
        "    total = 1",
        "    total = total + 1",
        "    retornar total",
        "escribir Sumar(), total"
    ]).stdout, ["2 5"]);

    assert.deepEqual(run([
        "Externa()",
        "    Interna()",
        "        retornar valor",
        "    valor = 2",
        "    retornar Interna()",
        "escribir Externa()"
    ]).stdout, ["2"]);
});

test("una variable del ciclo que se modifica en el cuerpo conserva su valor en la siguiente vuelta", () => {
    assert.deepEqual(
        run(["para i = 1 hasta 10", "    escribir i", "    i = i + 3"]).stdout,
        ["1", "5", "9"]
    );
});

test("leer una global antes de que se asigne informa un error en español", () => {
    const execution = run([
        "Ver()",
        "    retornar g",
        "escribir Ver()",
        "g = 3"
    ]);

    assert.equal(execution.status, 70);
    assert.match(execution.stderr, /La variable «g» se usó antes de asignarle un valor\./u);
    assert.match(execution.stderr, /Línea 2/u);
});
