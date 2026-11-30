import { PRIVATE_GUI_MANIFEST } from "../../src/infrastructure/gui/PrivateGuiProject.js";

export function privateGuiLockFixture() {
    const { name, version, dependencies } = PRIVATE_GUI_MANIFEST;
    return { name, version, lockfileVersion: 3, requires: true, packages: {
        "": { name, version, dependencies: { ...dependencies } },
        "node_modules/node-gtk": { version: dependencies["node-gtk"],
            resolved: `https://registry.npmjs.org/node-gtk/-/node-gtk-${dependencies["node-gtk"]}.tgz`,
            integrity: `sha512-${Buffer.alloc(64, 7).toString("base64")}` }
    } };
}
