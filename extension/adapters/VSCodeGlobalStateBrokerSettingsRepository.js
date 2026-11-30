import { VSCodeGlobalStateBrokerSnapshotRepository } from "./VSCodeGlobalStateBrokerSnapshotRepository.js";

export const BROKER95_GLOBAL_SETTINGS_KEY =
    "broker95.settings";
export const BROKER95_CORRUPT_SETTINGS_KEY =
    "broker95.settings.corrupt";

export class VSCodeGlobalStateBrokerSettingsRepository extends VSCodeGlobalStateBrokerSnapshotRepository {
    constructor(globalState, options = {}) {
        super(globalState, {
            key: options.settingsKey ?? BROKER95_GLOBAL_SETTINGS_KEY,
            corruptKey: options.corruptSettingsKey ?? BROKER95_CORRUPT_SETTINGS_KEY,
            format: "broker95-corrupt-settings",
            quarantineData: snapshot => ({ snapshotMetadata: describeSnapshot(snapshot) })
        });
    }
}

function describeSnapshot(snapshot) {
    const isObject =
        snapshot != null &&
        typeof snapshot === "object" &&
        !Array.isArray(snapshot);
    const formatVersion =
        isObject &&
        Number.isInteger(
            snapshot.formatVersion
        )
            ? snapshot.formatVersion
            : null;

    return Object.freeze({
        valueType: Array.isArray(snapshot)
            ? "array"
            : snapshot === null
                ? "null"
                : typeof snapshot,
        recognizedFormat:
            isObject &&
            snapshot.format ===
                "broker95-settings",
        formatVersion,
        hasSettingsObject:
            isObject &&
            snapshot.settings != null &&
            typeof snapshot.settings ===
                "object" &&
            !Array.isArray(
                snapshot.settings
            )
    });
}
