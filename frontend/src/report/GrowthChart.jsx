import { useState } from "react";

import { formatGrowthTime, growthCurve, growthShare, SIZE_TICKS, timeTicks } from "./GrowthCurve.js";

/** Sistema de coordenadas del trazo: el SVG se estira hasta ocupar el área. */
const AREA = Object.freeze({ left: 0, right: 100, top: 0, bottom: 100 });
const AXES = "Eje horizontal: Tamaño de entrada. Eje vertical: Tiempo de ejecución.";
/** Desde esta parte del ancho, el cuadro va a la izquierda del punto para no salirse. */
const FLIP_AT = 0.55;

/**
 * Curva de crecimiento de una conclusión. Sin un orden que dibujar quedan los ejes. El
 * color sale del tema del editor: de `charts.green`, el más bajo, a `charts.orange`.
 */
export default function GrowthChart({ notation, growth }) {
    const samples = growth?.samples ?? null;
    const ticks = samples == null ? [] : timeTicks(samples);
    const [size, setSize] = useState(null);
    const curve = samples == null ? null : growthCurve(samples, AREA).map(command => command.join(" ")).join(" ");
    const followPointer = ({ currentTarget, clientX }) => {
        const { left, width } = currentTarget.getBoundingClientRect();
        const last = samples.length - 1;

        setSize(Math.min(last, Math.max(0, Math.round((clientX - left) / width * last))));
    };

    return (
        <section className="growth-chart" style={{ "--growth-share": `${growthShare(growth?.rank ?? 0) * 100}%` }}>
            <header>
                <strong>Crecimiento asintótico</strong>
                <span>{notation}</span>
            </header>
            <div
                className="growth-plot"
                role="img"
                aria-label={samples == null
                    ? `Gráfica de crecimiento sin datos porque la complejidad no está determinada. ${AXES}`
                    : `Gráfica de crecimiento ${notation}. ${AXES}`}
            >
                <span className="growth-axis growth-axis-time">Tiempo de ejecución</span>
                <div className="growth-ticks growth-ticks-time">
                    {ticks.toReversed().map(tick => <span key={tick}>{formatGrowthTime(tick)}</span>)}
                </div>
                <div
                    className="growth-area"
                    onPointerMove={samples == null ? undefined : followPointer}
                    onPointerLeave={() => setSize(null)}
                >
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <path className="growth-grid" d={gridPath(ticks)} />
                        {curve != null && <path className="growth-fill" d={`${curve} L 100 100 L 0 100 Z`} />}
                        {curve != null && <path className="growth-line" d={curve} />}
                    </svg>
                    {size != null && (
                        <GrowthPoint
                            size={size}
                            time={samples[size]}
                            x={size / (samples.length - 1)}
                            y={1 - samples[size] / ticks.at(-1)}
                        />
                    )}
                </div>
                <div className="growth-ticks growth-ticks-size">
                    {SIZE_TICKS.map(tick => <span key={tick}>{tick}</span>)}
                </div>
                <span className="growth-axis growth-axis-size">Tamaño de entrada</span>
            </div>
        </section>
    );
}

/** El punto de la curva bajo el cursor, con sus valores. `x` e `y` van de 0 a 1. */
function GrowthPoint({ size, time, x, y }) {
    return (
        <>
            <span className="growth-point" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
            <span
                className={x > FLIP_AT ? "growth-tooltip before" : "growth-tooltip"}
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            >
                <strong>Tamaño de entrada: {size}</strong>
                Tiempo de ejecución: {formatGrowthTime(time)}
            </span>
        </>
    );
}

function gridPath(ticks) {
    const last = Math.max(1, ticks.length - 1);
    const heights = ticks.length === 0 ? [100] : ticks.map((_, index) => 100 - 100 * index / last);

    return [
        ...heights.map(height => `M 0 ${height} H 100`),
        ...SIZE_TICKS.map(size => `M ${size * 10} 0 V 100`)
    ].join(" ");
}
