import { buildNode } from "./NodeBuilder.js";
import { buildEdge } from "./EdgeBuilder.js";
import { escapeMermaidLabel } from "./MermaidLabel.js";


/**
 * Construye un subgrafo Mermaid.
 *
 * Un subgrafo contiene sus propios nodos
 * y conexiones internas.
 *
 * @param {Object} subgraph
 * @param {string} subgraph.id
 * @param {{text: string}} subgraph.title
 * @param {Object[]} subgraph.nodes
 * @param {Object[]} subgraph.edges
 *
 * @returns {string}
 */
export function buildSubgraph({

    id,

    title,

    nodes = [],

    edges = [],

    direction

}) {

    const output = [

        `subgraph ${id}["${escapeMermaidLabel(title.text)}"]`,

        `    direction ${direction}`

    ];


    for (const node of nodes) {

        output.push(
            `    ${buildNode(node)}`
        );

    }


    for (const edge of edges) {

        output.push(
            `    ${buildEdge(edge)}`
        );

    }


    output.push("end");


    return output.join("\n");

}
