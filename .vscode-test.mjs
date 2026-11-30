import {
    existsSync
} from "node:fs";
import path from "node:path";
import {
    fileURLToPath
} from "node:url";

import {
    defineConfig
} from "@vscode/test-cli";
import { createVSCodeTestProfile, createVSCodeTestWorkspace } from "./scripts/architecture/vscode-test-profile.mjs";

const projectRoot =
    fileURLToPath(
        new URL(".", import.meta.url)
    );
const configuredExecutable =
    process.env
        .VSCODE_EXECUTABLE_PATH;
const localWindowsExecutable =
    process.platform === "win32" &&
    process.env.LOCALAPPDATA
        ? path.join(
            process.env.LOCALAPPDATA,
            "Programs",
            "Microsoft VS Code",
            "Code.exe"
        )
        : null;
const vscodeExecutable =
    [
        configuredExecutable,
        localWindowsExecutable
    ].find(
        candidate =>
            candidate &&
            existsSync(candidate)
    );

const profile = createVSCodeTestProfile();
process.once("exit", () => profile.dispose());
const workspace = createVSCodeTestWorkspace(profile);

// @vscode/test-electron pasa sus argumentos mediante cmd en Windows.
const pathArgument = value => process.platform === "win32" ? `"${value}"` : value;
const profileArgument = (flag, value) =>
    `--${flag}=${pathArgument(value)}`;

export default defineConfig({
    label: "extension-host",
    files:
        "test/extension/**/*.test.js",
    extensionDevelopmentPath:
        projectRoot,
    version: "stable",
    useInstallation:
        vscodeExecutable
            ? {
                fromPath:
                    vscodeExecutable
            }
            : undefined,
    launchArgs: [
        pathArgument(workspace),
        "--disable-workspace-trust",
        "--disable-extensions",
        "--skip-add-to-recently-opened",
        profileArgument("user-data-dir", profile.userData),
        profileArgument("extensions-dir", profile.extensions)
    ],
    mocha: {
        timeout: 30000
    },
    env: {
        CLRS_EXTENSION_TEST: "1"
    }
});
