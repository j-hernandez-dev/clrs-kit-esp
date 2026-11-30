import { Broker95ConnectionStatus, Broker95Panel } from "../Broker95ViewStore.js";
import { deriveBroker95CipherVisualState } from "../scene/Broker95CipherVisualState.js";
import {
    createBroker95ProviderExperience,
    focusBroker95Configuration
} from "./Broker95ProviderExperience.js";
import Broker95CipherScene from "../scene/Broker95CipherScene.jsx";

export function CipherPanel({
    state,
    store,
    expanded,
    onToggleExpanded
}) {
    const experience = createBroker95ProviderExperience(state);
    const online = experience.configured && experience.tone !== "warning";
    const visualState =
        deriveBroker95CipherVisualState(
            state
        );
    const connecting = state.connection ===
        Broker95ConnectionStatus.CONNECTING;
    const statusText = connecting
        ? "ENLAZANDO"
        : experience.title;

    return (
        <aside
            className={
                `broker95-cipher-panel ${
                    expanded ? "expanded" : ""
                }`
            }
            aria-labelledby="broker95-cipher-title"
            aria-describedby="broker95-cipher-description"
        >
            <div
                id="broker95-cipher-title"
                className="broker95-section-label"
            >
                INTERMEDIARIO // CIPHER
            </div>

            <button
                type="button"
                className={
                    `broker95-cipher-screen ${
                        online ? "online" : "offline"
                    }`
                }
                aria-label={
                    expanded
                        ? `${statusText}. Contraer vista de CIPHER.`
                        : `${statusText}. Ampliar vista de CIPHER.`
                }
                aria-expanded={expanded}
                aria-pressed={expanded}
                data-cipher-state={visualState}
                title={
                    expanded
                        ? "Volver a la vista miniatura"
                        : "Ampliar CIPHER"
                }
                onClick={onToggleExpanded}
            >
                <Broker95CipherScene
                    visualState={visualState}
                    signal={state.cipherSignal}
                />
            </button>

            <div
                className="broker95-cipher-status"
                role="status"
                aria-live="polite"
                aria-atomic="true"
            >
                <span className={
                    online ? "online" : "offline"
                } />
                <strong>{statusText}</strong>
            </div>
            <p id="broker95-cipher-description">
                {experience.message}
            </p>

            <div className="broker95-cipher-provider">
                <strong>{experience.provider?.label ?? "Proveedor pendiente"}</strong>
                <span>{experience.endpointLabel}</span>
                <code>{state.settings.model || "Sin modelo seleccionado"}</code>
                <button type="button" onClick={() => {
                    store.setActivePanel(Broker95Panel.SETTINGS);
                    globalThis.requestAnimationFrame(() =>
                        focusBroker95Configuration(experience.actionTarget)
                    );
                }}>
                    CONFIGURAR CIPHER
                </button>
            </div>

            <div className="broker95-link-details">
                <span>
                    HOST
                    <b>{
                        state.connection ===
                            Broker95ConnectionStatus.READY
                            ? "CONECTADO"
                            : "PENDIENTE"
                    }</b>
                </span>
                <span>
                    OPERACIÓN
                    <b>{
                        state.operation.status ===
                            "busy"
                            ? state.operation
                                .operation
                            : "EN ESPERA"
                    }</b>
                </span>
            </div>
        </aside>
    );
}
