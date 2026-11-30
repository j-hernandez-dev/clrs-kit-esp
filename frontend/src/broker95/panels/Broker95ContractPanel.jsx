import { Metric, EmptyPanel, formatMoney } from "./Broker95PanelDisplay.jsx";

const RISK_LABELS = Object.freeze({
    low: "Bajo",
    medium: "Medio",
    high: "Alto",
    extreme: "Extremo"
});

export function ContractPanel({ gameState }) {
    const contracts = gameState?.contracts ?? [];
    const activeContract = contracts.find(
        contract =>
            contract.id ===
            gameState?.activeContractId
    ) ?? null;
    const pendingContracts = contracts
        .filter(contract =>
            contract.state === "pending"
        )
        .sort((left, right) =>
            right.createdOrder -
            left.createdOrder
        );
    const recentContracts = contracts
        .filter(contract =>
            contract.state === "completed" ||
            contract.state === "failed"
        )
        .sort((left, right) =>
            right.createdOrder -
            left.createdOrder
        )
        .slice(0, 6);

    if (
        !activeContract &&
        pendingContracts.length === 0 &&
        recentContracts.length === 0
    ) {
        return (
            <EmptyPanel
                eyebrow="MESA DE CONTRATOS"
                title="Sin operaciones registradas"
                text="Solicita contratos desde la terminal con ai -new. La terminal conserva el control del ciclo de juego."
            />
        );
    }

    return (
        <section className="broker95-contract-panel">
            <header className="broker95-panel-header">
                <div>
                    <span>MESA DE OPERACIONES</span>
                    <h2>Contratos</h2>
                </div>
                <span className="broker95-contract-count">
                    {activeContract
                        ? `ACTIVO #${activeContract.id}`
                        : `${pendingContracts.length} PENDIENTES`}
                </span>
            </header>

            {activeContract ? (
                <ActiveContractCard
                    contract={activeContract}
                />
            ) : (
                <p className="broker95-contract-note">
                    No hay un contrato activo. Selecciona uno desde la terminal con <code>ai -set &lt;id&gt;</code>.
                </p>
            )}

            {pendingContracts.length > 0 && (
                <ContractCollection
                    title="Bandeja pendiente"
                    contracts={pendingContracts}
                />
            )}

            {recentContracts.length > 0 && (
                <ContractCollection
                    title="Resultados recientes"
                    contracts={recentContracts}
                    recent
                />
            )}
        </section>
    );
}

function ActiveContractCard({ contract }) {
    return (
        <article className="broker95-active-contract">
            <header>
                <div>
                    <span>
                        CONTRATO #{contract.id}
                    </span>
                    <h3>{contract.title}</h3>
                </div>
                <span className={
                    `broker95-risk ${contract.risk}`
                }>
                    {RISK_LABELS[contract.risk]}
                </span>
            </header>

            <div className="broker95-contract-meta">
                <Metric
                    label="Cliente"
                    value={contract.client}
                />
                <Metric
                    label="Familia"
                    value={contract.familyName}
                />
                <Metric
                    label="Paga potencial"
                    value={formatMoney(
                        contract.payPotential
                    )}
                />
            </div>

            <section>
                <h4>Objetivo</h4>
                <p>{contract.description}</p>
            </section>
            <section>
                <h4>Requisitos</h4>
                <ol>
                    {contract.requirements.map(
                        (requirement, index) => (
                            <li key={
                                `${index}:${requirement}`
                            }>
                                {requirement}
                            </li>
                        )
                    )}
                </ol>
            </section>
            <section className="broker95-contract-tests">
                <header>
                    <h4>Casos de prueba</h4>
                    <span>
                        {contract.testCases?.length ?? 0}
                    </span>
                </header>
                <p>
                    El programa debe superar todos los casos para completar la evidencia funcional.
                </p>
                {contract.testCases?.length > 0 ? (
                    <div className="broker95-test-case-grid">
                        {contract.testCases.map(
                            testCase => (
                                <article
                                    key={testCase.id}
                                    className="broker95-test-case"
                                >
                                    <header>
                                        <strong>
                                            [{testCase.id}]
                                        </strong>
                                        <span>
                                            {testCaseKindLabel(
                                                testCase.kind
                                            )}
                                        </span>
                                    </header>
                                    <p>
                                        {testCase.explanation}
                                    </p>
                                    <dl>
                                        <TestCaseDatum
                                            label="Entrada"
                                            value={formatTestCaseData(
                                                testCase.stdin
                                            )}
                                            code
                                        />
                                        <TestCaseDatum
                                            label="Salida esperada"
                                            value={formatTestCaseData(
                                                testCase.expected
                                            )}
                                            code
                                        />
                                        <TestCaseDatum
                                            label="Comparador"
                                            value={testComparisonLabel(
                                                testCase.comparison
                                            )}
                                        />
                                        <TestCaseDatum
                                            label="Requisitos"
                                            value={
                                                testCase.requirementIds
                                                    .join(", ")
                                            }
                                        />
                                        <TestCaseDatum
                                            label="Tiempo máximo"
                                            value={
                                                String(
                                                    testCase.timeoutMs
                                                ) + " ms"
                                            }
                                        />
                                    </dl>
                                </article>
                            )
                        )}
                    </div>
                ) : (
                    <p className="broker95-contract-tests-empty">
                        Este contrato no contiene casos declarativos disponibles.
                    </p>
                )}
            </section>
        </article>
    );
}

function TestCaseDatum({
    label,
    value,
    code = false
}) {
    return (
        <div>
            <dt>{label}</dt>
            <dd>
                {code
                    ? <code>{value}</code>
                    : value}
            </dd>
        </div>
    );
}

function formatTestCaseData(value) {
    return JSON.stringify(value ?? "");
}

function testCaseKindLabel(kind) {
    return {
        normal: "NORMAL",
        boundary: "CASO LÍMITE",
        invalid: "ENTRADA INVÁLIDA"
    }[kind] ?? String(kind).toUpperCase();
}

function testComparisonLabel(comparison) {
    return {
        exact: "TEXTO EXACTO",
        trimmed: "SIN ESPACIOS EXTERIORES",
        "normalized-whitespace":
            "ESPACIOS NORMALIZADOS",
        lines: "LÍNEAS EN ORDEN",
        "unordered-lines":
            "LÍNEAS SIN ORDEN",
        number: "NÚMERO",
        "number-tolerance":
            "NÚMERO CON TOLERANCIA",
        json: "JSON",
        "array-ordered":
            "ARREGLO EN ORDEN",
        "array-unordered":
            "ARREGLO SIN ORDEN",
        boolean: "VALOR LÓGICO",
        contains: "CONTIENE TEXTO",
        "regex-safe": "PATRÓN SEGURO"
    }[comparison] ??
        String(comparison).toUpperCase();
}

function ContractCollection({
    title,
    contracts,
    recent = false
}) {
    return (
        <section className="broker95-contract-collection">
            <div>
                <h3>{title}</h3>
                <span>{contracts.length}</span>
            </div>
            <div className="broker95-contract-grid">
                {contracts.map(contract => (
                    <article key={contract.id}>
                        <header>
                            <span>#{contract.id}</span>
                            <b className={
                                `broker95-contract-state ${contract.state}`
                            }>
                                {contractStateLabel(
                                    contract.state
                                )}
                            </b>
                        </header>
                        <h4>{contract.title}</h4>
                        <p>
                            {contract.categoryName}
                        </p>
                        <footer>
                            <span className={
                                `broker95-risk ${contract.risk}`
                            }>
                                {RISK_LABELS[
                                    contract.risk
                                ]}
                            </span>
                            <dl className="broker95-contract-payment">
                                <div>
                                    <dt>Potencial</dt>
                                    <dd>
                                        {formatMoney(
                                            contract.payPotential
                                        )}
                                    </dd>
                                </div>
                                {recent && (
                                    <div>
                                        <dt>Final</dt>
                                        <dd>
                                            {formatMoney(
                                                contract.payout
                                            )}
                                        </dd>
                                    </div>
                                )}
                            </dl>
                        </footer>
                    </article>
                ))}
            </div>
        </section>
    );
}

function contractStateLabel(state) {
    return {
        pending: "PENDIENTE",
        completed: "COMPLETADO",
        failed: "FALLIDO"
    }[state] ?? "REGISTRADO";
}
