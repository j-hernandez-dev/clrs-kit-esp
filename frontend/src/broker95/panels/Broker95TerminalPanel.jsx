import { memo, useEffect, useRef, useState } from "react";
import { Broker95ConnectionStatus } from "../Broker95ViewStore.js";

export function TerminalPanel({
    state,
    bridge,
    store
}) {
    const [input, setInput] = useState("");
    const [followingOutput, setFollowingOutput] =
        useState(true);
    const outputRef = useRef(null);
    const busy = state.connection !==
        Broker95ConnectionStatus.READY ||
        state.operation.status === "busy";

    useEffect(
        () => {
            const output = outputRef.current;

            if (output && followingOutput) {
                output.scrollTop =
                    output.scrollHeight;
            }
        },
        [state.terminalEntries, followingOutput]
    );

    const submit = event => {
        event.preventDefault();

        if (
            busy ||
            !store.appendUserInput(input)
        ) {
            return;
        }

        bridge.submitTerminal(input);
        setInput("");
    };

    return (
        <section className="broker95-terminal-panel">
            <header className="broker95-panel-header">
                <div>
                    <span>CONSOLA SEGURA</span>
                    <h2>Terminal</h2>
                </div>
                <span
                    id="broker95-terminal-help"
                    className="broker95-terminal-hint"
                >
                    raíz: ai
                </span>
            </header>

            <div
                ref={outputRef}
                className="broker95-terminal-output"
                role="log"
                tabIndex={0}
                aria-label="Historial de la terminal de BROKER.95"
                aria-live="polite"
                aria-relevant="additions text"
                aria-busy={
                    state.operation.status ===
                    "busy"
                }
                onScroll={event => {
                    const output =
                        event.currentTarget;
                    const atBottom =
                        output.scrollHeight -
                        output.scrollTop -
                        output.clientHeight < 24;

                    setFollowingOutput(atBottom);
                }}
            >
                {state.terminalEntries.length === 0 && (
                    <p className="broker95-terminal-empty">
                        Esperando respuesta del Host…
                    </p>
                )}
                {state.terminalEntries.map(entry => (
                    <TerminalEntry
                        key={entry.id}
                        entry={entry}
                    />
                ))}
            </div>

            {!followingOutput && (
                <button
                    type="button"
                    className="broker95-follow-output"
                    onClick={() => {
                        const output =
                            outputRef.current;

                        if (output) {
                            output.scrollTop =
                                output.scrollHeight;
                        }

                        setFollowingOutput(true);
                    }}
                >
                    IR A LA RESPUESTA MÁS RECIENTE
                </button>
            )}

            <form
                className="broker95-terminal-input"
                onSubmit={submit}
                aria-busy={busy}
            >
                <label htmlFor="broker95-command">
                    &gt;
                </label>
                <input
                    id="broker95-command"
                    value={input}
                    maxLength={16384}
                    autoComplete="off"
                    spellCheck="false"
                    placeholder="ai -?"
                    aria-label="Comando de BROKER.95"
                    aria-describedby="broker95-terminal-help"
                    disabled={busy}
                    onChange={event =>
                        setInput(event.target.value)
                    }
                />
                <button
                    type="submit"
                    disabled={busy}
                >
                    ENVIAR
                </button>
            </form>
        </section>
    );
}

const TerminalEntry = memo(
    function TerminalEntry({ entry }) {
        return (
            <div className={
                `broker95-terminal-entry ${entry.kind}`
            }>
                <span>{entryPrefix(entry.kind)}</span>
                <pre>{entry.text}</pre>
            </div>
        );
    }
);

function entryPrefix(kind) {
    return {
        user: "broker@95:~$",
        cipher: "cipher@95:~#",
        system: "system@95:~#",
        error: "error@95:~!",
        dim: "···"
    }[kind] ?? "system@95:~#";
}
