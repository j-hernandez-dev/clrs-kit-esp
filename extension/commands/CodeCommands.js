import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { targetUri } from "./CommandTarget.js";

/** Registra las órdenes de ejecutar, detener y exportar, y la presentación del costo. */
export function registerCodeCommands(context, options = {}) {
    const { commands, languages } = requireObject(options.vscodeApi, "vscodeApi");
    const controller = requirePort(options.controller, "codeCommandController",
        ["runProgram", "stopProgram", "toggleCost", "generateJavaScript"]);
    const codeLensProvider = requirePort(options.codeLensProvider, "codeLensProvider", ["refresh", "provideCodeLenses"]);
    const costDecorator = requirePort(options.costDecorator, "costDecorator", ["start", "refresh"]);
    const viewState = requireObject(options.viewState, "viewState");
    const lifecycle = requirePort(options.lifecycle, "extensionLifecycle", ["add"]);
    const register = (name, run) => lifecycle.add(commands.registerCommand(name, run));

    register("CLRS.runCode", target => controller.runProgram(context.extensionPath, targetUri(target)));
    register("CLRS.stopCode", () => controller.stopProgram());
    register("CLRS.toggleCost", () => controller.toggleCost(viewState, codeLensProvider, () => costDecorator.refresh()));
    register("CLRS.generateCode", target => controller.generateJavaScript(targetUri(target)));
    lifecycle.add(languages.registerCodeLensProvider({ language: options.config.languageId }, codeLensProvider));
    costDecorator.start();

    return { controller };
}
