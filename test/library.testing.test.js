import test from "node:test";
import assert from "node:assert/strict";

import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { TestingFunctionName } from "../src/standard-library/LibraryNames.js";
import { listCallableFunctions } from "../frontend/src/editor/DiagramCallCatalog.js";
import { analyzeCosts } from "./support/ProgramCosts.js";

/**
 * `clrs.lib.tst` en el lenguaje: se incluye, se resuelve y se documenta como
 * las otras bibliotecas.
 */

const MAIN = "/p/orden.prueba.clrs";
const TST = "incluir \"clrs.lib.tst\"\n";
const FILES = {
    "/p/cuenta.clrs":
        "incluir \"clrs.lib.std\"\nRetirar(saldo, monto)\n    si monto > saldo\n" +
        "        LanzarError(\"Saldo insuficiente\")\n    retornar saldo - monto\n" +
        "Total(A[])\n    t = 0\n    para i = 0 hasta Longitud(A) - 1\n        t = t + A[i]\n    retornar t\n"
};
const PROGRAM = `${TST}incluir "./cuenta.clrs"

ProbarTotal()
    AfirmarIgual(6, Total([1, 2, 3]))

ProbarSaldoInsuficiente()
    mensaje = AfirmarError(Retirar, [100, 500])
    AfirmarContiene("Saldo", mensaje)
`;
const names = Object.values(TestingFunctionName);

test("el formulario de llamadas del diagrama las ofrece sólo si se incluyen", () => {
    const listed = libraries => listCallableFunctions({ functions: [], libraries })
        .filter(item => item.library === "clrs.lib.tst")
        .map(item => item.name);

    assert.deepEqual(listed(["clrs.lib.tst"]).sort(), [...names].sort());
    assert.deepEqual(listed(["clrs.lib.std"]), []);
});

test("el informe de complejidad dice que no se miden y conserva el de la función probada", () => {
    const report = complexityReportBuilder.build(analyzeCosts({ [MAIN]: PROGRAM, ...FILES }));
    const worst = name => report.functions.find(item => item.name === name).worst;

    assert.equal(worst("Total").conclusion.notation, "Θ(n)");
    assert.equal(worst("ProbarTotal").status, "unknown");
    assert.match(worst("ProbarTotal").original.text, /Biblioteca de pruebas: el trabajo de AfirmarIgual no se mide/u);
});
