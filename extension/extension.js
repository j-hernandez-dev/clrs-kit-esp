import * as vscode from "vscode";

import { createExtensionApplication } from "./composition/createExtensionApplication.js";

let activeApplication = null;

/** @param {vscode.ExtensionContext} context */
export function activate(context) {
    activeApplication ??= createExtensionApplication({ vscodeApi: vscode, context });

    return activeApplication;
}

export function deactivate() {
    const application = activeApplication;
    activeApplication = null;
    application?.dispose();
}
