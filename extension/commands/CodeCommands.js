import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { Product } from "../sdk/SdkGeneration.js";
import { targetUri } from "./CommandTarget.js";
import { OPEN_TEST_EXPLORER } from "./TestExplorer.js";

/** Registra las órdenes de ejecutar, detener, probar y generar, y la presentación del costo. */
export function registerCodeCommands(options = {}) {
    const { commands, languages } = requireObject(options.vscodeApi, "vscodeApi");
    const controller = requirePort(options.controller, "codeCommandController", ["runProgram", "stopProgram", "toggleCost"]);
    const generation = requirePort(options.generationController, "generationController", ["generate"]);
    const codeLensProvider = requirePort(options.codeLensProvider, "codeLensProvider", ["refresh", "provideCodeLenses"]);
    const costDecorator = requirePort(options.costDecorator, "costDecorator", ["start", "refresh"]);
    const viewState = requireObject(options.viewState, "viewState");
    const lifecycle = requirePort(options.lifecycle, "extensionLifecycle", ["add"]);
    const register = (name, run) => lifecycle.add(commands.registerCommand(name, run));

    register("CLRS.runCode", target => controller.runProgram(targetUri(target)));
    register("CLRS.stopCode", () => controller.stopProgram());
    register("CLRS.testCode", () => commands.executeCommand(OPEN_TEST_EXPLORER));
    register("CLRS.compileCode", target => generation.generate(Product.COMPILED, targetUri(target)));
    register("CLRS.exportCode", target => generation.generate(Product.EXECUTABLE, targetUri(target)));
    register("CLRS.toggleCost", () => controller.toggleCost(viewState, codeLensProvider, () => costDecorator.refresh()));
    lifecycle.add(languages.registerCodeLensProvider({ language: options.config.languageId }, codeLensProvider));
    costDecorator.start();

    return { controller };
}
