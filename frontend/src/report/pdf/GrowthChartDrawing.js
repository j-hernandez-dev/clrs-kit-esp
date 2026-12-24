import {
    createAsymptoticGrowthProfile,
    formatGrowthTime,
    growthChannels
} from "../AsymptoticGrowthProfile.js";
import { drawCells, TextFont, widthOf } from "../../pdf/TextShaper.js";

const COLORS = Object.freeze({ low: [34, 139, 84], high: [209, 98, 22] });
const AXIS_COLOR = [150, 156, 170];
const GRID_COLOR = [226, 229, 237];
const TEXT_COLOR = [98, 104, 120];
const TICK_SIZE = 6.5;
const TITLE_SIZE = 7;
/** Tensión de la curva: la misma que usa la gráfica del informe. */
const TENSION = 0.3;

/** La gráfica de crecimiento del informe, como una fila de trazos vectoriales. */
export function growthChartRow(shaper, notation, { width, height }) {
    const profile = createAsymptoticGrowthProfile(notation);
    const label = (text, size = TICK_SIZE) => shaper.shape(text, { font: TextFont.REGULAR, size, color: TEXT_COLOR });

    return {
        height,
        draw(page, x, y) {
            const step = profile.available ? tickStep(Math.max(...profile.samples.map(sample => sample.time))) : 1;
            const top = profile.available
                ? Math.ceil(Math.max(...profile.samples.map(sample => sample.time)) / step - 1e-9) * step
                : 1;
            const ticks = profile.available
                ? Array.from({ length: Math.round(top / step) + 1 }, (_, index) => {
                    const value = index * step;
                    return { value, cells: label(formatGrowthTime(value)) };
                })
                : [];
            const plot = {
                left: x + 14 + Math.max(0, ...ticks.map(tick => widthOf(tick.cells))),
                right: x + width - 4,
                top: y + 5,
                bottom: y + height - 24
            };
            const place = (size, time) => [
                plot.left + (plot.right - plot.left) * size / 10,
                plot.bottom - (plot.bottom - plot.top) * time / top
            ];

            if (profile.available) {
                const color = growthChannels(profile.rank, COLORS);
                const curve = smooth(profile.samples.map(sample => place(sample.size, sample.time)), plot);

                page.path([...curve, ["L", plot.right, plot.bottom], ["L", plot.left, plot.bottom], ["Z"]], {
                    fill: color.map(channel => Math.round(255 - (255 - channel) * 0.12))
                });
                drawGrid(page, plot, ticks.map(tick => place(0, tick.value)[1]), label);
                page.path(curve, { stroke: color, lineWidth: 1.5 });
                for (const { value, cells } of ticks) {
                    drawCells(page, cells, plot.left - 4 - widthOf(cells), place(0, value)[1] + TICK_SIZE * 0.35);
                }
            } else {
                drawGrid(page, plot, [plot.bottom], label);
                const message = label("Sin datos: la complejidad no está determinada", TITLE_SIZE);
                drawCells(page, message, (plot.left + plot.right - widthOf(message)) / 2, (plot.top + plot.bottom) / 2);
            }

            const size = label("Tamaño de entrada", TITLE_SIZE);
            drawCells(page, size, (plot.left + plot.right - widthOf(size)) / 2, y + height - 3);
            const time = label("Tiempo de ejecución", TITLE_SIZE);
            drawCells(page, time, x + 6, (plot.top + plot.bottom + widthOf(time)) / 2, { vertical: true });
        }
    };
}

function drawGrid(page, plot, heights, label) {
    for (const height of heights) {
        page.line(plot.left, height, plot.right, height, { color: GRID_COLOR, lineWidth: 0.5 });
    }
    for (let size = 0; size <= 10; size += 2) {
        const x = plot.left + (plot.right - plot.left) * size / 10;
        page.line(x, plot.top, x, plot.bottom, { color: GRID_COLOR, lineWidth: 0.5 });
        const cells = label(String(size));
        drawCells(page, cells, x - widthOf(cells) / 2, plot.bottom + 9);
    }
    page.line(plot.left, plot.top, plot.left, plot.bottom, { color: AXIS_COLOR, lineWidth: 0.75 });
    page.line(plot.left, plot.bottom, plot.right, plot.bottom, { color: AXIS_COLOR, lineWidth: 0.75 });
}

/** Separación «redonda» (1, 2 o 5 por una potencia de diez) para unas cinco marcas. */
function tickStep(maximum) {
    const raw = Math.max(maximum, 1) / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    const factor = [1, 2, 5, 10].find(value => value * power >= raw * (1 - 1e-9)) ?? 10;

    return factor * power;
}

/** Curva por los puntos, sin salir del área de la gráfica. */
function smooth(points, plot) {
    const clamp = value => Math.min(plot.bottom, Math.max(plot.top, value));
    const controls = points.map((point, index) => {
        const previous = points[index - 1] ?? point;
        const next = points[index + 1] ?? point;
        const before = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        const after = Math.hypot(next[0] - point[0], next[1] - point[1]);
        const total = before + after || 1;
        const slope = [next[0] - previous[0], next[1] - previous[1]];

        return {
            before: [point[0] - slope[0] * TENSION * before / total, clamp(point[1] - slope[1] * TENSION * before / total)],
            after: [point[0] + slope[0] * TENSION * after / total, clamp(point[1] + slope[1] * TENSION * after / total)]
        };
    });

    return points.map((point, index) => index === 0
        ? ["M", ...point]
        : ["C", ...controls[index - 1].after, ...controls[index].before, ...point]);
}
