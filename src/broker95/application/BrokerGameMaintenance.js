import { requirePort } from "../../application/ports/ApplicationPorts.js";
import { clearBrokerCategoryHistory, resetBrokerGameProgress } from "../core/BrokerStateTransition.js";

/** Acciones locales autoritativas; los ajustes de CIPHER no forman parte de la partida. */
export class BrokerGameMaintenance {
    constructor(gameSession) {
        this.gameSession = requirePort(gameSession, "brokerGameSession", ["transact"]);
    }

    clearCategoryHistory() {
        return this.gameSession.transact(clearBrokerCategoryHistory);
    }

    resetProgress() {
        return this.gameSession.transact(resetBrokerGameProgress);
    }
}
