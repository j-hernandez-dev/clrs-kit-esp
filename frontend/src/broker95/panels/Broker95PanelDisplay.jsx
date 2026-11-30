export function Metric({ label, value }) {
    return (
        <div className="broker95-metric">
            <span>{label}</span>
            <strong>{value}</strong>
        </div>
    );
}

export function EmptyPanel({ eyebrow, title, text }) {
    return (
        <section className="broker95-empty-panel">
            <span>{eyebrow}</span>
            <div aria-hidden="true">[ ]</div>
            <h2>{title}</h2>
            <p>{text}</p>
        </section>
    );
}

export function formatMoney(value) {
    return new Intl.NumberFormat(
        "es-MX",
        {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 0
        }
    ).format(Number(value ?? 0));
}

export function learningStatusLabel(status) {
    return {
        locked: "BLOQUEADA",
        available: "ESTÁS AQUÍ",
        completed: "COMPLETADA"
    }[status] ?? "BLOQUEADA";
}
