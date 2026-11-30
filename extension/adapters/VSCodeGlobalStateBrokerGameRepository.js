import { VSCodeGlobalStateBrokerSnapshotRepository } from "./VSCodeGlobalStateBrokerSnapshotRepository.js";

export const BROKER95_GLOBAL_STATE_KEY =
    "broker95.gameState";
export const BROKER95_CORRUPT_STATE_KEY =
    "broker95.gameState.corrupt";

export class VSCodeGlobalStateBrokerGameRepository extends VSCodeGlobalStateBrokerSnapshotRepository {
    constructor(globalState, options = {}) {
        super(globalState, {
            key: options.stateKey ?? BROKER95_GLOBAL_STATE_KEY,
            corruptKey: options.corruptStateKey ?? BROKER95_CORRUPT_STATE_KEY,
            format: "broker95-corrupt-state",
            quarantineData: snapshot => ({ snapshot })
        });
    }
}
