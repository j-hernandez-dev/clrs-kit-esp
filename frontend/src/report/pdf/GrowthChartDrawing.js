import { drawCells, TextFont, widthOf } from "../../pdf/TextShaper.js";
import { formatGrowthTime, growthCurve, growthShare, SIZE_TICKS, timeTicks } from "../GrowthCurve.js";

const LOW_COLOR = [34, 139, 84];
const HIGH_COLOR = [209, 98, 22];
const AXIS_COLOR = [150, 156, 170];
const GRID_COLOR = [226, 229, 237];
const TEXT_COLOR = [98, 104, 120];
const TICK_SIZE = 6.5;
const TITLE_SIZE = 7;

/** La gráfica de crecimiento del informe, como una fila de trazos vectoriales. */
export function growthChartRow(shaper, growth, { width, height }) {
    const label = (text, size = TICK_SIZE) => shaper.shape(text, { font: TextFont.REGULAR, size, color: TEXT_COLOR });
    const ticks = (growth == null ? [] : timeTicks(growth.samples))
        .map(value => ({ value, cells: label(formatGrowthTime(value)) }));

    return {
        height,
        draw(page, x, y) {
            const plot = {
                left: x + 14 + Math.max(0, ...ticks.map(tick => widthOf(tick.cells))),
                right: x + width - 4,
                top: y + 5,
                bottom: y + height - 24
            };

            if (growth == null) {
                drawGrid(page, plot, [plot.bottom], label);
                const message = label("Sin datos: la complejidad no está determinada", TITLE_SIZE);
                drawCells(page, message, (plot.left + plot.right - widthOf(message)) / 2, (plot.top + plot.bottom) / 2);
            } else {
                const color = mixColor(growthShare(growth.rank));
                const curve = growthCurve(growth.samples, plot);
                const heightOf = value => plot.bottom - (plot.bottom - plot.top) * value / ticks.at(-1).value;

                page.path([...curve, ["L", plot.right, plot.bottom], ["L", plot.left, plot.bottom], ["Z"]], {
                    fill: color.map(channel => Math.round(255 - (255 - channel) * 0.12))
                });
                drawGrid(page, plot, ticks.map(({ value }) => heightOf(value)), label);
                page.path(curve, { stroke: color, lineWidth: 1.5 });
                for (const { value, cells } of ticks) {
                    drawCells(page, cells, plot.left - 4 - widthOf(cells), heightOf(value) + TICK_SIZE * 0.35);
                }
            }

            const size = label("Tamaño de entrada", TITLE_SIZE);
            drawCells(page, size, (plot.left + plot.right - widthOf(size)) / 2, y + height - 3);
            const time = label("Tiempo de ejecución", TITLE_SIZE);
            drawCells(page, time, x + 6, (plot.top + plot.bottom + widthOf(time)) / 2, { vertical: true });
        }
    };
}

function mixColor(share) {
    return LOW_COLOR.map((channel, index) => Math.round(channel + (HIGH_COLOR[index] - channel) * share));
}

function drawGrid(page, plot, heights, label) {
    for (const height of heights) {
        page.line(plot.left, height, plot.right, height, { color: GRID_COLOR, lineWidth: 0.5 });
    }
    for (const size of SIZE_TICKS) {
        const x = plot.left + (plot.right - plot.left) * size / SIZE_TICKS.at(-1);
        page.line(x, plot.top, x, plot.bottom, { color: GRID_COLOR, lineWidth: 0.5 });
        const cells = label(String(size));
        drawCells(page, cells, x - widthOf(cells) / 2, plot.bottom + 9);
    }
    page.line(plot.left, plot.top, plot.left, plot.bottom, { color: AXIS_COLOR, lineWidth: 0.75 });
    page.line(plot.left, plot.bottom, plot.right, plot.bottom, { color: AXIS_COLOR, lineWidth: 0.75 });
}
