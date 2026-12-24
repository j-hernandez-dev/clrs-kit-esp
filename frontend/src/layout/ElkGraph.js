import { DIAGRAM_NODE_ROLES as ROLE } from "../../../src/api/shared/visualization.js";
import { FLOW_MARGIN, LANE_GAP, LAYER_GAP } from "./ForwardFlow.js";
import { CONNECTION_STYLES } from "../config/ConnectionStyles.js";
import { DIRECTIONS } from "../config/Directions.js";

const ROUTING = Object.freeze({
    [CONNECTION_STYLES.CURVED]: "SPLINES",
    [CONNECTION_STYLES.STRAIGHT]: "POLYLINE",
    [CONNECTION_STYLES.ORTHOGONAL]: "ORTHOGONAL"
});

// FIXED_POS conserva la coordenada tangencial. Sin borderOffset ELK
// proyectaría la otra coordenada al rectángulo envolvente del nodo.
function elkPort(port, figure) {
    const { id, side, x, y } = port;
    const offset = {
        north: -y, east: x - figure.width, south: y - figure.height, west: -x
    }[side];
    return {
        id, x, y, width: 0, height: 0,
        layoutOptions: {
            "elk.port.side": side.toUpperCase(),
            "elk.port.borderOffset": String(offset)
        }
    };
}

// Grafo desechable por ámbito: ELK puede mutarlo. No se copian el código,
// las etiquetas CLRS, las identidades de edición ni el contenido del panel.
export function createElkGraph({ scene, figures, ports, measurements }, group) {
    const hasLoop = group.nodes.some(node => node.identity?.role === ROLE.LOOP_DECISION);
    const padding = FLOW_MARGIN;
    return {
        id: "root",
        layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": scene.direction === DIRECTIONS.VERTICAL ? "DOWN" : "RIGHT",
            "elk.edgeRouting": ROUTING[scene.connectionStyle],
            "elk.randomSeed": "1",
            "elk.padding": `[top=${padding},left=${padding},bottom=${padding},right=${padding}]`,
            "elk.spacing.nodeNode": String(LANE_GAP),
            "elk.layered.spacing.nodeNodeBetweenLayers": String(LAYER_GAP),
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
            "elk.layered.mergeEdges": "false",
            // Las cabeceras preceden al cuerpo en el modelo. Sin este criterio
            // ELK puede invertir la entrada al ciclo al elegir qué arco romper.
            ...(hasLoop ? {
                "elk.layered.cycleBreaking.strategy": "MODEL_ORDER"
            } : {
                "elk.layered.edgeLabels.centerLabelPlacementStrategy": "TAIL_LAYER",
                "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE"
            })
        },
        children: group.nodes.map(({ id }) => {
            const figure = figures.byId[id];
            return {
                id, width: figure.width, height: figure.height,
                layoutOptions: { "elk.portConstraints": "FIXED_POS" },
                ports: ports.byNodeId[id].map(key => elkPort(ports.byId[key], figure))
            };
        }),
        edges: group.edges.map(({ id, label }) => {
            const { source, target } = ports.byEdgeId[id];
            const edge = { id, sources: [source], targets: [target] };
            if (label) {
                const box = measurements.byId[label.id];
                // ELK ignora etiquetas sin texto. El marcador nunca se pinta.
                edge.labels = [{ id: label.id, text: "x", width: box.width + 12, height: box.height + 4 }];
            }
            return edge;
        })
    };
}
