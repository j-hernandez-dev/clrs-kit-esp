import { useEffect, useMemo, useRef, useState } from "react";
import { broker95Bridge } from "./Broker95Bridge.js";
import { Broker95Panel, broker95ViewStore } from "./Broker95ViewStore.js";
import {
    BROKER95_PANEL_DEFINITIONS,
    createBroker95PanelBadges,
    moveBroker95Panel
} from "./panels/Broker95PanelNavigation.js";
import {
    createBroker95AlertAccessibility,
    createBroker95AssertiveStatus,
    createBroker95PoliteStatus,
    createBroker95TabAccessibleLabel
} from "./accessibility/Broker95Accessibility.js";
import {
    Broker95AudioEngine,
    Broker95SoundEffect,
    deriveBroker95StateSoundEffects
} from "./audio/index.js";
import { Metric, formatMoney } from "./panels/Broker95PanelDisplay.jsx";
import { TerminalPanel } from "./panels/Broker95TerminalPanel.jsx";
import { LearningPanel } from "./panels/Broker95LearningPanel.jsx";
import { ContractPanel } from "./panels/Broker95ContractPanel.jsx";
import { StatisticsPanel } from "./panels/Broker95StatisticsPanel.jsx";
import { EconomyPanel } from "./panels/Broker95EconomyPanel.jsx";
import { CipherPanel } from "./panels/Broker95CipherPanel.jsx";
import { SettingsPanel } from "./panels/Broker95SettingsPanel.jsx";

import "./broker95.css";

export default function Broker95App({
    bridge = broker95Bridge,
    store = broker95ViewStore
}) {
    const state = useBroker95State(store);
    const [cipherExpanded, setCipherExpanded] =
        useState(false);
    const audioEngine = useMemo(
        () => new Broker95AudioEngine(),
        []
    );
    const previousAudioState = useRef(null);

    useEffect(
        () => bridge.connect({
            onMessage: message =>
                store.applyHostMessage(message),
            onError: error =>
                store.reportBridgeError(error)
        }),
        [bridge, store]
    );

    useEffect(
        () => {
            audioEngine.configure(
                state.settings.audio
            );
        },
        [
            audioEngine,
            state.settings.audio
        ]
    );

    useEffect(
        () => {
            const effects =
                deriveBroker95StateSoundEffects(
                    previousAudioState.current,
                    state
                );

            previousAudioState.current = state;

            effects.forEach((effect, index) => {
                audioEngine.play(effect, {
                    delayMs: index * 180
                });
            });
        },
        [audioEngine, state]
    );

    useEffect(
        () => () => audioEngine.dispose(),
        [audioEngine]
    );

    useEffect(
        () => {
            if (!cipherExpanded) {
                return undefined;
            }

            const closeWithEscape = event => {
                if (event.key === "Escape") {
                    setCipherExpanded(false);
                }
            };

            globalThis.addEventListener?.(
                "keydown",
                closeWithEscape
            );

            return () => globalThis
                .removeEventListener?.(
                    "keydown",
                    closeWithEscape
                );
        },
        [cipherExpanded]
    );

    return (
        <main
            className="broker95-app"
            aria-labelledby="broker95-title"
            onClickCapture={event => {
                if (
                    event.target.closest?.(
                        "button"
                    )
                ) {
                    void audioEngine
                        .playFromGesture(
                            Broker95SoundEffect
                                .CRT_CLICK
                        );
                }
            }}
            onKeyDownCapture={event => {
                if (
                    isMechanicalKeyEvent(event)
                ) {
                    void audioEngine
                        .playFromGesture(
                            Broker95SoundEffect
                                .MECHANICAL_KEY
                        );
                }
            }}
        >
            <a
                className="broker95-skip-link"
                href="#broker95-console"
            >
                Saltar a los paneles
            </a>
            <AccessibilityAnnouncements
                state={state}
            />
            <div
                className="broker95-scanlines"
                aria-hidden="true"
            />

            <Header state={state} />

            <section className="broker95-workspace">
                <CipherPanel
                    state={state}
                    store={store}
                    expanded={cipherExpanded}
                    onToggleExpanded={() =>
                        setCipherExpanded(value =>
                            !value
                        )
                    }
                />

                <section
                    id="broker95-console"
                    className="broker95-console"
                    aria-label="Consola y paneles de BROKER.95"
                    tabIndex={-1}
                >
                    <PanelTabs
                        state={state}
                        store={store}
                    />

                    <div
                        className="broker95-panel-frame"
                        id={
                            `broker95-panel-${state.activePanel}`
                        }
                        role="tabpanel"
                        aria-labelledby={
                            `broker95-tab-${state.activePanel}`
                        }
                        tabIndex={0}
                        aria-busy={
                            state.operation.status ===
                            "busy"
                        }
                    >
                        {state.activePanel ===
                            Broker95Panel.TERMINAL && (
                            <TerminalPanel
                                state={state}
                                bridge={bridge}
                                store={store}
                            />
                        )}
                        {state.activePanel ===
                            Broker95Panel.CONTRACT && (
                            <ContractPanel
                                gameState={
                                    state.gameState
                                }
                            />
                        )}
                        {state.activePanel ===
                            Broker95Panel.LEARNING && (
                            <LearningPanel
                                state={state}
                                store={store}
                                bridge={bridge}
                            />
                        )}
                        {state.activePanel ===
                            Broker95Panel.ECONOMY && (
                            <EconomyPanel
                                state={state}
                                bridge={bridge}
                            />
                        )}
                        {state.activePanel ===
                            Broker95Panel.STATISTICS && (
                            <StatisticsPanel
                                gameState={
                                    state.gameState
                                }
                            />
                        )}
                        {state.activePanel ===
                            Broker95Panel.SETTINGS && (
                            <SettingsPanel
                                state={state}
                                bridge={bridge}
                                audioEngine={
                                    audioEngine
                                }
                            />
                        )}
                    </div>
                </section>
            </section>

            <footer className="broker95-footer">
                <span>
                    SISTEMA LOCAL // ESTADO AUTORITATIVO EN HOST
                </span>
                <span>
                    SESIÓN {shortSession(
                        state.sessionId
                    )}
                </span>
            </footer>
        </main>
    );
}

function AccessibilityAnnouncements({ state }) {
    const politeStatus =
        createBroker95PoliteStatus(state);
    const assertiveStatus =
        createBroker95AssertiveStatus(state);

    return (
        <>
            <div
                className="broker95-visually-hidden"
                role="status"
                aria-live="polite"
                aria-atomic="true"
            >
                {politeStatus}
            </div>
            <div
                className="broker95-visually-hidden"
                role="alert"
                aria-live="assertive"
                aria-atomic="true"
            >
                {assertiveStatus}
            </div>
        </>
    );
}

function PanelTabs({ state, store }) {
    const tabRefs = useRef({});
    const badges = useMemo(
        () => createBroker95PanelBadges(
            state
        ),
        [state]
    );
    const selectPanel = panel => {
        store.setActivePanel(panel);
        tabRefs.current[panel]?.focus();
    };
    const navigate = event => {
        const nextPanel = moveBroker95Panel(
            state.activePanel,
            event.key
        );

        if (!nextPanel) {
            return;
        }

        event.preventDefault();
        selectPanel(nextPanel);
    };

    return (
        <nav
            className="broker95-tabs"
            aria-label="Paneles de BROKER.95"
            role="tablist"
            aria-orientation="horizontal"
            onKeyDown={navigate}
        >
            {BROKER95_PANEL_DEFINITIONS.map(
                definition => {
                    const selected =
                        state.activePanel ===
                        definition.id;
                    const badge =
                        badges[definition.id];

                    return (
                        <button
                            type="button"
                            key={definition.id}
                            ref={element => {
                                tabRefs.current[
                                    definition.id
                                ] = element;
                            }}
                            id={definition.tabId}
                            role="tab"
                            className={
                                selected
                                    ? "active"
                                    : ""
                            }
                            aria-controls={
                                definition.panelId
                            }
                            aria-selected={selected}
                            aria-label={
                                createBroker95TabAccessibleLabel(
                                    definition.id,
                                    definition.label,
                                    badge,
                                    state
                                )
                            }
                            tabIndex={selected ? 0 : -1}
                            onClick={() =>
                                selectPanel(
                                    definition.id
                                )
                            }
                        >
                            <span>{definition.label}</span>
                            {badge && (
                                <b aria-hidden="true">
                                    {badge}
                                </b>
                            )}
                        </button>
                    );
                }
            )}
        </nav>
    );
}

function Header({ state }) {
    const game = state.gameState;
    const alert = game?.alertLevel ?? 0;
    const alertLimit = game?.economy
        ?.alertLimit ?? 10;
    const gameOver = game?.gameOver === true;
    const alertAccessibility =
        createBroker95AlertAccessibility(game);

    return (
        <header className="broker95-header">
            <div className="broker95-brand">
                <span
                    className="broker95-brand-mark"
                    aria-hidden="true"
                >
                    95
                </span>
                <div>
                    <h1 id="broker95-title">
                        BROKER.95
                    </h1>
                    <p>RED PRIVADA DE CONTRATOS</p>
                </div>
            </div>

            <div className="broker95-metrics">
                <Metric
                    label="Saldo"
                    value={formatMoney(
                        game?.money ?? 0
                    )}
                />
                <Metric
                    label="Contrato"
                    value={
                        game?.activeContractId == null
                            ? "NINGUNO"
                            : `#${game.activeContractId}`
                    }
                />
                <div className="broker95-alert-metric">
                    <span>Alerta</span>
                    <strong>
                        {gameOver
                            ? "GAME OVER"
                            : `${alert}/${alertLimit}`}
                    </strong>
                    <div
                        {...alertAccessibility}
                        className={
                            `broker95-alert-track ${
                                gameOver
                                    ? "critical"
                                    : ""
                            }`
                        }
                    >
                        <i style={{
                            width:
                                `${Math.min(
                                    alert,
                                    alertLimit
                                ) /
                                    alertLimit *
                                    100}%`
                        }} />
                    </div>
                </div>
            </div>
        </header>
    );
}

function useBroker95State(store) {
    const [state, setState] = useState(
        store.getState
    );

    useEffect(
        () => store.subscribe(setState),
        [store]
    );

    return state;
}

function isMechanicalKeyEvent(event) {
    const tagName = event.target?.tagName
        ?.toLowerCase();
    const editable =
        tagName === "input" ||
        tagName === "textarea" ||
        event.target?.isContentEditable === true;

    if (!editable || event.ctrlKey || event.metaKey) {
        return false;
    }

    return event.key.length === 1 || [
        "Backspace",
        "Delete",
        "Enter",
        "Tab"
    ].includes(event.key);
}

function shortSession(sessionId) {
    if (!sessionId) {
        return "PENDIENTE";
    }

    return sessionId.length > 20
        ? `${sessionId.slice(0, 17)}…`
        : sessionId;
}
