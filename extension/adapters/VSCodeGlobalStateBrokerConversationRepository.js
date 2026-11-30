import { VSCodeGlobalStateBrokerSnapshotRepository } from "./VSCodeGlobalStateBrokerSnapshotRepository.js";

export const BROKER95_GLOBAL_CONVERSATION_KEY =
    "broker95.conversation";
export const BROKER95_CORRUPT_CONVERSATION_KEY =
    "broker95.conversation.corrupt";

export class VSCodeGlobalStateBrokerConversationRepository extends VSCodeGlobalStateBrokerSnapshotRepository {
    constructor(globalState, options = {}) {
        super(globalState, {
            key: options.conversationKey ?? BROKER95_GLOBAL_CONVERSATION_KEY,
            corruptKey: options.corruptConversationKey ?? BROKER95_CORRUPT_CONVERSATION_KEY,
            format: "broker95-corrupt-conversation",
            quarantineData: snapshot => ({ snapshotMetadata: describeSnapshot(snapshot) })
        });
    }
}

function describeSnapshot(snapshot) {
    const isObject =
        snapshot != null &&
        typeof snapshot === "object" &&
        !Array.isArray(snapshot);
    const state = isObject &&
        snapshot.state != null &&
        typeof snapshot.state === "object" &&
        !Array.isArray(snapshot.state)
        ? snapshot.state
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
                "broker95-conversation-history",
        formatVersion:
            isObject &&
            Number.isInteger(
                snapshot.formatVersion
            )
                ? snapshot.formatVersion
                : null,
        declaredTurnCount:
            Array.isArray(state?.turns)
                ? state.turns.length
                : null
    });
}
