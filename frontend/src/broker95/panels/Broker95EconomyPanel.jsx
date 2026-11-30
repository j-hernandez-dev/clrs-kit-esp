import { Metric, EmptyPanel, formatMoney } from "./Broker95PanelDisplay.jsx";

export function EconomyPanel({ state, bridge }) {
    const game = state.gameState;
    const economy = game?.economy;
    const busy = state.operation.status ===
        "busy";

    if (!game || !economy) {
        return (
            <EmptyPanel
                eyebrow="ECONOMÍA LOCAL"
                title="Sin datos disponibles"
                text="El Host está restaurando el estado económico persistente."
            />
        );
    }

    return (
        <section className="broker95-economy-panel">
            <header className="broker95-panel-header">
                <div>
                    <span>CONTROL DE EXPOSICIÓN</span>
                    <h2>Economía y alerta</h2>
                </div>
                <span className={
                    `broker95-economy-status ${
                        game.gameOver
                            ? "critical"
                            : "active"
                    }`
                }>
                    {game.gameOver
                        ? "PARTIDA TERMINADA"
                        : "SISTEMA OPERATIVO"}
                </span>
            </header>

            <div className="broker95-economy-summary">
                <Metric
                    label="Saldo disponible"
                    value={formatMoney(game.money)}
                />
                <Metric
                    label="Nivel de alerta"
                    value={game.gameOver
                        ? "11 — GAME OVER"
                        : `${game.alertLevel}/${economy.alertLimit}`}
                />
            </div>

            {game.gameOver && (
                <div
                    className="broker95-game-over-notice"
                    role="alert"
                >
                    <strong>EXPOSICIÓN TOTAL</strong>
                    <p>
                        Las compras están bloqueadas porque la partida ha terminado.
                    </p>
                </div>
            )}

            {!game.gameOver &&
                game.alertLevel === 0 && (
                <p className="broker95-economy-note">
                    No hay alerta que reducir. Las contramedidas se habilitarán cuando el nivel sea mayor que cero.
                </p>
            )}

            <div className="broker95-countermeasure-grid">
                {economy.countermeasures.map(
                    countermeasure => (
                        <article
                            className="broker95-countermeasure"
                            key={countermeasure.id}
                        >
                            <div>
                                <span>
                                    {countermeasure.reset
                                        ? "REINICIO TOTAL"
                                        : `REDUCCIÓN −${countermeasure.reduction}`}
                                </span>
                                <h3>
                                    {countermeasure.name}
                                </h3>
                            </div>
                            <strong>
                                {formatMoney(
                                    countermeasure.price
                                )}
                            </strong>
                            <p id={
                                `broker95-countermeasure-${countermeasure.id}`
                            }>
                                {countermeasure.reset
                                    ? "Restablece inmediatamente la alerta a cero."
                                    : `Reduce inmediatamente ${countermeasure.reduction} ${countermeasure.reduction === 1 ? "nivel" : "niveles"} de alerta.`}
                            </p>
                            <button
                                type="button"
                                disabled={
                                    busy ||
                                    !countermeasure
                                        .available
                                }
                                aria-describedby={
                                    `broker95-countermeasure-${countermeasure.id}`
                                }
                                aria-label={
                                    countermeasure.available
                                        ? `Comprar ${countermeasure.name} por ${formatMoney(countermeasure.price)}`
                                        : `${countermeasure.name}: ${countermeasureUnavailableText(countermeasure.unavailableReason)}`
                                }
                                title={
                                    countermeasure
                                        .available
                                        ? `Comprar ${countermeasure.name}`
                                        : countermeasureUnavailableText(
                                            countermeasure
                                                .unavailableReason
                                        )
                                }
                                onClick={() =>
                                    bridge
                                        .purchaseCountermeasure(
                                            countermeasure.id
                                        )
                                }
                            >
                                {countermeasure.available
                                    ? "COMPRAR"
                                    : countermeasureUnavailableText(
                                        countermeasure
                                            .unavailableReason
                                    )}
                            </button>
                        </article>
                    )
                )}
            </div>

            <p className="broker95-economy-footnote">
                El costo y la reducción se aplican de forma inmediata y persistente en el Extension Host.
            </p>
        </section>
    );
}

function countermeasureUnavailableText(reason) {
    return {
        game_over: "BLOQUEADA",
        alert_zero: "ALERTA EN CERO",
        insufficient_funds: "SALDO INSUFICIENTE"
    }[reason] ?? "NO DISPONIBLE";
}
