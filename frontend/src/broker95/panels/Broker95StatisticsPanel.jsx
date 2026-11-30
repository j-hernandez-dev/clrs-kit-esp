import { Metric, EmptyPanel, formatMoney } from "./Broker95PanelDisplay.jsx";

export function StatisticsPanel({ gameState }) {
    const statistics =
        gameState?.statisticsView;

    if (!statistics) {
        return (
            <EmptyPanel
                eyebrow="PERFIL LOCAL"
                title="Sin datos disponibles"
                text="El Host está restaurando las estadísticas persistentes."
            />
        );
    }

    return (
        <section className="broker95-statistics-panel">
            <header className="broker95-panel-header">
                <div>
                    <span>
                        {statistics.summary.gameOver
                            ? "EXPEDIENTE FINAL"
                            : "EXPEDIENTE ACUMULATIVO"}
                    </span>
                    <h2>Estadísticas</h2>
                </div>
                <span className={
                    `broker95-stat-status ${
                        statistics.summary.gameOver
                            ? "final"
                            : "active"
                    }`
                }>
                    {statistics.summary.gameOver
                        ? "GAME OVER"
                        : "PARTIDA ACTIVA"}
                </span>
            </header>

            <div className="broker95-stat-grid">
                <Metric
                    label="Completados"
                    value={
                        statistics.summary
                            .completed
                    }
                />
                <Metric
                    label="Fallidos"
                    value={
                        statistics.summary.failed
                    }
                />
                <Metric
                    label="Tasa de éxito"
                    value={`${
                        statistics.summary
                            .successRate
                    }%`}
                />
                <Metric
                    label="Ganancia histórica"
                    value={formatMoney(
                        statistics.summary
                            .totalEarned
                    )}
                />
                <Metric
                    label="Saldo actual"
                    value={formatMoney(
                        statistics.summary
                            .currentMoney
                    )}
                />
                <Metric
                    label="Alerta"
                    value={
                        statistics.summary.gameOver
                            ? "11 — GAME OVER"
                            : `${statistics.summary.alertLevel}/${statistics.summary.alertLimit}`
                    }
                />
            </div>

            <div className="broker95-stat-sections">
                {statistics.learningRoutes?.length > 0 && (
                    <section className="broker95-learning-statistics">
                        <h3>Rutas de aprendizaje</h3>
                        {statistics.learningRoutes.map(
                            route => (
                                <div
                                    className="broker95-stat-row broker95-learning-stat-row"
                                    key={route.routeId}
                                >
                                    <span>{route.label}</span>
                                    <div
                                        className="broker95-stat-bar"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={
                                            route.progressPercent
                                        }
                                        aria-label={
                                            `${route.label}: ${route.progressPercent}% completado`
                                        }
                                    >
                                        <i style={{
                                            width:
                                                `${route.progressPercent}%`
                                        }} />
                                    </div>
                                    <strong>
                                        {route.completedLessons}/{route.totalLessons}
                                        <small>
                                            {formatMoney(
                                                route.totalPayout
                                            )} ganado
                                        </small>
                                    </strong>
                                </div>
                            )
                        )}
                    </section>
                )}

                <section>
                    <h3>Contratos por riesgo</h3>
                    {statistics.risks.map(
                        bucket => (
                        <div
                            className="broker95-stat-row"
                            key={bucket.risk}
                        >
                            <span>{bucket.label}</span>
                            <div
                                className="broker95-stat-bar"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={
                                    bucket.distributionPercent
                                }
                                aria-label={
                                    `${bucket.distributionPercent}% de contratos de riesgo ${bucket.label}`
                                }
                            >
                                <i style={{
                                    width:
                                        `${bucket.distributionPercent}%`
                                }} />
                            </div>
                            <strong>
                                {bucket.total}
                                <small>
                                    {bucket.completed} aprobados · {bucket.failed} fallidos
                                </small>
                            </strong>
                        </div>
                    ))}
                </section>

                <section>
                    <h3>Perfil técnico</h3>
                    {statistics.technicalProfile
                        .map(bucket => (
                            <div
                                className="broker95-profile-row"
                                key={bucket.criterion}
                            >
                                <span>
                                    {bucket.label}
                                </span>
                                <div
                                    role="progressbar"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={
                                        bucket.score
                                    }
                                    aria-label={
                                        `${bucket.label}: ${bucket.score} de 100`
                                    }
                                >
                                    <i style={{
                                        width:
                                            `${bucket.score}%`
                                    }} />
                                </div>
                                <strong>
                                    {bucket.sampleCount === 0
                                        ? "—"
                                        : `${bucket.score}/100`}
                                    <small>
                                        {formatSamples(
                                            bucket.sampleCount
                                        )}
                                    </small>
                                </strong>
                            </div>
                        ))}
                </section>

                <section className="broker95-specialties">
                    <div className="broker95-specialties-heading">
                        <div>
                            <h3>Especialidades</h3>
                            <p>
                                La cobertura cuenta categorías completadas al menos una vez dentro de cada familia.
                            </p>
                        </div>
                        <span>
                            {statistics.families.length} FAMILIAS
                        </span>
                    </div>
                    <div className="broker95-specialty-grid">
                        {statistics.families.map(
                            family => (
                                <article
                                    className="broker95-specialty-row"
                                    key={family.familyId}
                                >
                                    <div>
                                        <strong>
                                            {family.familyName}
                                        </strong>
                                        <small>
                                            {family.completed} completados · {family.failed} fallidos
                                        </small>
                                    </div>
                                    <div
                                        className="broker95-specialty-bar"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={
                                            family.coveragePercent
                                        }
                                        aria-label={
                                            `${family.coveragePercent}% de cobertura en ${family.familyName}`
                                        }
                                    >
                                        <i style={{
                                            width:
                                                `${family.coveragePercent}%`
                                        }} />
                                    </div>
                                    <span>
                                        {family.completedCategories}/{family.categoryCount}
                                        <small>
                                            {family.coveragePercent}%
                                        </small>
                                    </span>
                                </article>
                            )
                        )}
                    </div>
                </section>
            </div>
        </section>
    );
}

function formatSamples(value) {
    return value === 1
        ? "1 contrato"
        : `${value} contratos`;
}
