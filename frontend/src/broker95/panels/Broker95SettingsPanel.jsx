import { useEffect, useState } from "react";
import {
    createBroker95ProviderExperience,
    focusBroker95Configuration
} from "./Broker95ProviderExperience.js";
import { Broker95SoundEffect } from "../audio/index.js";

export function SettingsPanel({
    state,
    bridge,
    audioEngine
}) {
    const [model, setModel] = useState(
        state.settings.model
    );
    const [baseUrl, setBaseUrl] = useState(
        state.settings.baseUrl ?? ""
    );
    const [apiKey, setApiKey] = useState("");
    const [audio, setAudio] = useState(
        state.settings.audio
    );
    const [confirmHistoryClear,
        setConfirmHistoryClear] = useState(false);
    const [confirmProgressReset,
        setConfirmProgressReset] = useState(false);
    const trackedCategoryCount = Object.keys(
        state.gameState?.categoryHistory ?? {}
    ).length;
    const experience = createBroker95ProviderExperience(state);
    const busy = experience.busy || state.connection !== "ready";
    const providers =
        state.settings.providers ?? [];
    const selectedProvider = providers.find(
        provider =>
            provider.id ===
                state.settings.providerId
    );
    const credentialKind =
        state.settings.credential?.kind ??
        "api-key";
    const credentialSupported =
        credentialKind !== "none";
    const credentialOptional =
        credentialKind === "optional-api-key";
    const credentialConfigured =
        state.settings.credential?.configured ??
        false;
    const localEndpoint =
        selectedProvider?.endpointKind ===
        "local";
    const lmStudioSelected =
        selectedProvider?.id === "lm-studio";
    const huggingFaceSelected =
        selectedProvider?.id === "hugging-face";
    const lmStudioCatalog =
        state.lmStudioModels?.providerId ===
            "lm-studio"
            ? state.lmStudioModels
            : null;

    useEffect(
        () => setModel(state.settings.model),
        [state.settings.model, state.settings.providerId]
    );

    useEffect(() => setApiKey(""), [state.settings.providerId]);

    useEffect(
        () => setBaseUrl(
            state.settings.baseUrl ?? ""
        ),
        [state.settings.baseUrl, state.settings.providerId]
    );

    const unsavedConfiguration = model.trim() !== state.settings.model ||
        (localEndpoint && baseUrl.trim() !== (state.settings.baseUrl ?? "")) ||
        apiKey.length > 0;

    useEffect(
        () => {
            setAudio(state.settings.audio);
            audioEngine.configure(
                state.settings.audio
            );
        },
        [audioEngine, state.settings.audio]
    );

    const updateLocalAudio = next => {
        setAudio(next);
        audioEngine.configure(next);
    };
    const persistAudio = next => {
        bridge.setAudioPreferences(next);
    };
    const persistSelectedVolume = event => {
        persistAudio({
            ...audio,
            volume: Number(
                event.currentTarget.value
            )
        });
    };

    return (
        <section className="broker95-settings-panel">
            <header className="broker95-panel-header">
                <div>
                    <span>ENLACE CON CIPHER</span>
                    <h2>Configuración</h2>
                </div>
                <span className={
                    `broker95-config-state ${
                        experience.verified
                            ? "configured"
                            : experience.configured && experience.tone !== "warning"
                            ? "pending" : "missing"
                    }`
                }>
                    {experience.title}
                </span>
            </header>

            <nav className="broker95-setup-steps" aria-label="Pasos para conectar a CIPHER">
                {experience.steps.map((step, index) => (
                    <button key={step.target + index} type="button"
                        disabled={busy}
                        className={step.complete ? "complete" : "pending"}
                        aria-label={`${index + 1}. ${step.label}. ${step.complete ? "Completado" : "Pendiente"}`}
                        onClick={() => focusBroker95Configuration(step.target)}>
                        <span className="broker95-setup-step-index" aria-hidden="true">
                            {step.complete ? "✓" : index + 1}
                        </span>
                        <span className="broker95-setup-step-label">
                            {step.label}
                        </span>
                    </button>
                ))}
            </nav>

            <div className="broker95-settings-form">
                <label htmlFor="broker95-provider">
                    Proveedor de CIPHER
                </label>
                <div>
                    <select
                        id="broker95-provider"
                        value={state.settings.providerId}
                        disabled={busy}
                        onChange={event => {
                            setApiKey("");
                            bridge.setProvider(
                                event.target.value
                            );
                        }}
                    >
                        {experience.groups.map(group => (
                            <optgroup key={group.label} label={group.label}>
                            {group.providers.map(provider => (
                            <option
                                key={provider.id}
                                value={provider.id}
                            >
                                {provider.label}
                            </option>
                            ))}
                            </optgroup>
                        ))}
                    </select>
                </div>
                <small>
                    Cada proveedor conserva su modelo y credencial. Cambiar de proveedor no reinicia tu partida ni las lecciones.
                </small>
            </div>

            <aside className="broker95-provider-guide" aria-labelledby="broker95-provider-guide-title">
                <strong id="broker95-provider-guide-title">{experience.endpointLabel}</strong>
                <p>{experience.dataHint}</p>
                <p>El proveedor ejecuta el modelo de IA; el modelo es quien genera las respuestas de CIPHER. Para contratos y evaluaciones, elige uno que admita JSON y siga instrucciones en español.</p>
            </aside>

            {localEndpoint && (
                <form
                    className="broker95-settings-form"
                    aria-busy={busy}
                    onSubmit={event => {
                        event.preventDefault();

                        if (
                            busy ||
                            baseUrl.length === 0
                        ) {
                            return;
                        }

                        bridge.setBaseUrl(baseUrl);
                    }}
                >
                    <label htmlFor="broker95-base-url">
                        URL del servidor local
                    </label>
                    <div>
                        <input
                            id="broker95-base-url"
                            disabled={busy}
                            aria-describedby="broker95-base-url-help"
                            type="url"
                            value={baseUrl}
                            maxLength={2048}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="http://127.0.0.1:1234/v1"
                            onChange={event =>
                                setBaseUrl(
                                    event.target.value
                                )
                            }
                        />
                        <button
                            type="submit"
                            disabled={busy}
                        >
                            GUARDAR URL
                        </button>
                    </div>
                    <small id="broker95-base-url-help">
                        Por seguridad sólo se admiten direcciones HTTP de esta computadora: localhost, 127.0.0.1 o ::1, siempre con puerto explícito.
                    </small>
                </form>
            )}

            <form
                className="broker95-settings-form"
                aria-busy={busy}
                onSubmit={event => {
                    event.preventDefault();

                    if (busy) {
                        return;
                    }

                    bridge.setModel(model);
                }}
            >
                <label htmlFor="broker95-model">
                    {lmStudioSelected
                        ? "Modelo de LM Studio"
                        : "Identificador del modelo"}
                </label>
                <div>
                    <input
                        id="broker95-model"
                        disabled={busy}
                        aria-describedby="broker95-model-help"
                        list={lmStudioSelected
                            ? "broker95-lm-studio-models"
                            : undefined}
                        value={model}
                        maxLength={256}
                        autoComplete="off"
                        placeholder="Identificador exacto del modelo"
                        onChange={event =>
                            setModel(
                                event.target.value
                            )
                        }
                    />
                    {lmStudioSelected && (
                        <datalist id="broker95-lm-studio-models">
                            {(lmStudioCatalog?.models ?? [])
                                .map(availableModel => (
                                    <option
                                        key={availableModel}
                                        value={availableModel}
                                    />
                                ))}
                        </datalist>
                    )}
                    <button
                        type="submit"
                        disabled={busy}
                    >
                        GUARDAR MODELO
                    </button>
                </div>
                <small id="broker95-model-help">
                    {lmStudioSelected && lmStudioCatalog
                        ? lmStudioCatalog.models.length > 0
                            ? `${lmStudioCatalog.models.length} ${lmStudioCatalog.models.length === 1 ? "modelo disponible" : "modelos disponibles"}. Elige una sugerencia y guarda el modelo.`
                            : "El servidor respondió, pero no expone modelos. Descarga o carga uno en LM Studio y actualiza la lista."
                        : experience.modelHint}
                </small>
            </form>

            {lmStudioSelected && (
                <section className="broker95-lm-studio-discovery">
                    <div>
                        <span>CATÁLOGO LOCAL</span>
                        <p role="status" aria-live="polite">
                            {lmStudioCatalog
                                ? lmStudioCatalog.models.length > 0
                                    ? "LM Studio está activo y publicó sus modelos visibles."
                                    : "LM Studio está activo, sin modelos visibles para CIPHER."
                                : "Inicia el servidor de LM Studio para detectar sus modelos sin escribir el identificador manualmente."}
                        </p>
                    </div>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                            bridge.discoverLmStudioModels()
                        }
                    >
                        {state.operation.operation ===
                            "llm/discover-lm-studio-models"
                            ? "BUSCANDO…"
                            : lmStudioCatalog
                                ? "ACTUALIZAR MODELOS"
                                : "BUSCAR MODELOS"}
                    </button>
                </section>
            )}

            {credentialSupported ? <form
                className="broker95-settings-form"
                aria-busy={busy}
                onSubmit={event => {
                    event.preventDefault();

                    if (
                        busy ||
                        apiKey.length === 0
                    ) {
                        return;
                    }

                    bridge.setApiKey(apiKey);
                    setApiKey("");
                }}
            >
                <label htmlFor="broker95-api-key">
                    {experience.credentialLabel}
                </label>
                <div>
                    <input
                        id="broker95-api-key"
                        disabled={busy}
                        aria-describedby="broker95-api-key-help"
                        type="password"
                        value={apiKey}
                        maxLength={16384}
                        autoComplete="new-password"
                        placeholder={
                            credentialConfigured
                                ? "••••••••••••••••"
                                : "Introduce una credencial"
                        }
                        onChange={event =>
                            setApiKey(
                                event.target.value
                            )
                        }
                    />
                    <button
                        type="submit"
                        disabled={busy}
                    >
                        {credentialConfigured
                            ? "ACTUALIZAR"
                            : "GUARDAR"}
                    </button>
                </div>
                <small id="broker95-api-key-help">
                    {credentialOptional
                        ? "LM Studio no requiere token de forma predeterminada. Si activaste uno en el servidor, se almacena exclusivamente en SecretStorage."
                        : huggingFaceSelected
                        ? 'Usa un token de Hugging Face con el permiso "Make calls to Inference Providers". Se guarda de forma segura para este proveedor.'
                        : "La clave se envía al Extension Host y se almacena exclusivamente en SecretStorage."}
                </small>
            </form> : (
                <div className="broker95-settings-form">
                    <label>Credencial</label>
                    <small>
                        {selectedProvider?.id === "ollama"
                            ? "Ollama se ejecuta localmente: inicia su servicio, descarga el modelo con ollama pull e introduce arriba su nombre exacto."
                            : "Este proveedor no necesita una API key."}
                    </small>
                </div>
            )}

            {credentialSupported && (
            <div className="broker95-settings-actions">
                <button
                    type="button"
                    disabled={
                        busy ||
                        !credentialConfigured
                    }
                    onClick={() =>
                        bridge.deleteApiKey()
                    }
                >
                    {credentialOptional || huggingFaceSelected
                        ? "ELIMINAR TOKEN"
                        : "ELIMINAR API KEY"}
                </button>
                <p>
                    BROKER.95 nunca muestra, registra ni devuelve la credencial guardada.
                </p>
            </div>
            )}

            <section className={`broker95-connection-test ${experience.tone}`} aria-busy={experience.testing}>
                <div>
                    <span>DIAGNÓSTICO DEL ENLACE</span>
                    <strong>
                        {selectedProvider?.label ??
                            state.settings.providerId}
                    </strong>
                    <p
                        role="status"
                        aria-live="polite"
                    >
                        {experience.message}
                    </p>
                    <small id="broker95-test-help">{unsavedConfiguration
                        ? "Guarda los cambios del modelo, la URL o la credencial antes de probar la conexión."
                        : experience.testHint}</small>
                </div>
                <button
                    id="broker95-connection-button"
                    type="button"
                    aria-describedby="broker95-test-help"
                    disabled={!experience.canTest || unsavedConfiguration}
                    onClick={() =>
                        bridge.testLlmConnection()
                    }
                >
                    {state.operation.operation ===
                        "llm/test-connection"
                        ? "COMPROBANDO…"
                        : "PROBAR CONEXIÓN"}
                </button>
            </section>

            <aside className="broker95-educational-help" aria-labelledby="broker95-educational-help-title">
                <h3 id="broker95-educational-help-title">Aprender con CIPHER</h3>
                <p>CIPHER es tu asistente de IA: puede darte pistas, responder preguntas y ayudarte a comprender tus resultados.</p>
                <p>La IA puede equivocarse. Comprueba siempre tu solución ejecutando el código y utilizando las herramientas de pruebas, depuración, análisis y visualización.</p>
                <p>Las reglas y el progreso del juego siguen siendo controlados por la extensión. Cambiar de modelo puede cambiar la calidad de las pistas, pero no esas reglas.</p>
            </aside>

            <section className="broker95-audio-settings">
                <header>
                    <div>
                        <span>SISTEMA SONORO</span>
                        <h3>Audio sintetizado</h3>
                    </div>
                    <b>
                        {audio.muted ||
                        audio.volume === 0
                            ? "SILENCIADO"
                            : "ACTIVO"}
                    </b>
                </header>

                <div className="broker95-audio-controls">
                    <button
                        type="button"
                        className="broker95-audio-toggle"
                        aria-pressed={audio.muted}
                        aria-label={
                            audio.muted
                                ? "Activar sonidos de BROKER.95"
                                : "Silenciar sonidos de BROKER.95"
                        }
                        onClick={() => {
                            const next = {
                                ...audio,
                                muted: !audio.muted
                            };

                            updateLocalAudio(next);
                            persistAudio(next);

                            if (!next.muted) {
                                void audioEngine
                                    .playFromGesture(
                                        Broker95SoundEffect
                                            .DIGITAL_CONFIRMATION,
                                        { force: true }
                                    );
                            }
                        }}
                    >
                        {audio.muted
                            ? "ACTIVAR SONIDO"
                            : "SILENCIAR"}
                    </button>

                    <label htmlFor="broker95-volume">
                        Volumen
                    </label>
                    <input
                        id="broker95-volume"
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        value={audio.volume}
                        aria-valuetext={
                            `${audio.volume} por ciento`
                        }
                        onChange={event => {
                            updateLocalAudio({
                                ...audio,
                                volume: Number(
                                    event.target.value
                                )
                            });
                        }}
                        onPointerUp={
                            persistSelectedVolume
                        }
                        onKeyUp={
                            persistSelectedVolume
                        }
                        onBlur={
                            persistSelectedVolume
                        }
                    />
                    <output htmlFor="broker95-volume">
                        {audio.volume}%
                    </output>

                    <button
                        type="button"
                        className="broker95-audio-test"
                        disabled={
                            audio.muted ||
                            audio.volume === 0
                        }
                        onClick={() => {
                            void audioEngine
                                .playFromGesture(
                                    Broker95SoundEffect
                                        .CIPHER_SIGNAL,
                                    { force: true }
                                );
                        }}
                    >
                        PROBAR SEÑAL
                    </button>
                </div>
                <small>
                    Ocho señales retro se generan localmente en el Webview. No se descargan archivos de audio ni se envía información fuera de VS Code.
                </small>
            </section>

            <section className="broker95-local-data">
                <header>
                    <div>
                        <span>PERSISTENCIA GLOBAL</span>
                        <h3>Datos locales</h3>
                    </div>
                    <b>
                        {trackedCategoryCount} CATEGORÍAS
                    </b>
                </header>
                <p>
                    La partida pertenece a este perfil de VS Code. Puedes reiniciar por separado el progreso de la partida o el historial usado para variar categorías.
                </p>

                <div className="broker95-local-data-actions">
                    {!confirmHistoryClear ? (
                        <button
                            type="button"
                            className="warning"
                            disabled={
                                busy ||
                                trackedCategoryCount === 0
                            }
                            onClick={() => {
                                setConfirmProgressReset(
                                    false
                                );
                                setConfirmHistoryClear(
                                    true
                                );
                            }}
                        >
                            LIMPIAR HISTORIAL DE CATEGORÍAS
                        </button>
                    ) : (
                        <div
                            className="broker95-confirm-action"
                            role="alert"
                        >
                            <span>
                                Se borrará únicamente la memoria de selección adaptativa. La partida, contratos, saldo, alerta y estadísticas se conservarán.
                            </span>
                            <button
                                type="button"
                                className="danger"
                                disabled={busy}
                                onClick={() => {
                                    bridge
                                        .clearCategoryHistory();
                                    setConfirmHistoryClear(
                                        false
                                    );
                                }}
                            >
                                CONFIRMAR LIMPIEZA
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    setConfirmHistoryClear(
                                        false
                                    )
                                }
                            >
                                CANCELAR
                            </button>
                        </div>
                    )}

                    {!confirmProgressReset ? (
                        <button
                            type="button"
                            className="danger"
                            disabled={busy}
                            onClick={() => {
                                setConfirmHistoryClear(
                                    false
                                );
                                setConfirmProgressReset(
                                    true
                                );
                            }}
                        >
                            BORRAR PROGRESO DE PARTIDA
                        </button>
                    ) : (
                        <div
                            className="broker95-confirm-action"
                            role="alert"
                        >
                            <span>
                                        Se borrarán todos los contratos, el contrato activo, el saldo, el nivel de alerta, las estadísticas, el perfil técnico y todo el progreso de Aprendizaje. La partida y ambas rutas educativas volverán a cero; Programación quedará disponible y Algoritmia volverá a estar bloqueada. El historial adaptativo de categorías y la configuración de CIPHER se conservarán.
                            </span>
                            <button
                                type="button"
                                className="danger"
                                disabled={busy}
                                onClick={() => {
                                    bridge
                                        .resetGameProgress();
                                    setConfirmProgressReset(
                                        false
                                    );
                                }}
                            >
                                CONFIRMAR BORRADO
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    setConfirmProgressReset(
                                        false
                                    )
                                }
                            >
                                CANCELAR
                            </button>
                        </div>
                    )}
                </div>
                <small>
                    El estado autoritativo continúa en el Extension Host; el Webview sólo solicita estas acciones.
                </small>
            </section>
        </section>
    );
}
