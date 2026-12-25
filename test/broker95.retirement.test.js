import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

import { CLRS_CONTEXTUAL_START_STATE, resolveCLRSContextualStart } from "../extension/getting-started/CLRSContextualStart.js";

// CLRS Kit 3.0.0 no ofrece BROKER.95: el videojuego será una extensión aparte.
const BROKER_REFERENCE = /broker/iu;

const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("el manifiesto no contribuye comandos, menús ni activación de BROKER.95", () => {
    const { contributes, activationEvents = [] } = manifest;
    assert.doesNotMatch(JSON.stringify(manifest.capabilities), BROKER_REFERENCE);
    assert.deepEqual(contributes.commands.filter(item => BROKER_REFERENCE.test(JSON.stringify(item))), []);
    assert.deepEqual(activationEvents.filter(event => BROKER_REFERENCE.test(event)), []);
    for (const [menu, items] of Object.entries(contributes.menus)) {
        assert.deepEqual(items.filter(item => BROKER_REFERENCE.test(JSON.stringify(item))), [], menu);
    }
    assert.ok(contributes.commands.every(item => item.icon !== "$(game)"));
});

test("el inicio guiado no tiene pasos ni recursos de BROKER.95", async () => {
    for (const walkthrough of manifest.contributes.walkthroughs) {
        assert.doesNotMatch(JSON.stringify(walkthrough), BROKER_REFERENCE, walkthrough.id);
    }
    const mediaFolder = new URL("../extension/getting-started/media/", import.meta.url);
    for (const file of await readdir(mediaFolder)) {
        assert.doesNotMatch(await readFile(new URL(file, mediaFolder), "utf8"), BROKER_REFERENCE, file);
    }
});

test("el inicio contextual no ofrece BROKER.95 en ningún estado", () => {
    const programUri = uri("/curso/programa.clrs");
    const testUri = uri("/curso/programa.prueba.clrs");
    const contexts = [
        resolveCLRSContextualStart(),
        resolveCLRSContextualStart({ programUris: [programUri] }),
        resolveCLRSContextualStart({ programUris: [programUri], testUris: [testUri] }),
        resolveCLRSContextualStart({ activeDocument: { languageId: "clrs-es", uri: programUri } }),
        resolveCLRSContextualStart({
            activeDocument: { languageId: "clrs-es", uri: programUri },
            testUris: [testUri]
        }),
        resolveCLRSContextualStart({
            activeDocument: { languageId: "clrs-es", uri: testUri },
            programUris: [programUri]
        })
    ];
    assert.deepEqual(new Set(contexts.map(({ state }) => state)), new Set(Object.values(CLRS_CONTEXTUAL_START_STATE)));
    for (const context of contexts) {
        assert.ok(context.actions.length > 0, context.state);
        for (const action of context.actions) {
            assert.doesNotMatch(`${action.label} ${action.commandId ?? ""}`, BROKER_REFERENCE, context.state);
            assert.doesNotMatch(action.label, /\$\(game\)/u, context.state);
        }
    }
});

function uri(path) {
    return Object.freeze({ scheme: "file", path, fsPath: path, toString: () => `file://${path}` });
}
