// Esquemas y modelo del diagrama que comparten la extensión y su vista.
export {
    DIAGRAM_DELETE_IMPACTS,
    DIAGRAM_EDITABLE_FIGURES,
    DIAGRAM_ENTITY_TYPES,
    DIAGRAM_NODE_EDIT_OPERATIONS,
    DIAGRAM_STRUCTURAL_FIGURES
} from "../../diagram/editing/DiagramEditSchema.js";
export { describeMethodLinks, readMethodNames, writeMethodNames } from "../../diagram/model/MethodLinkPreview.js";
export { normalizeExecutionFlow } from "../../runtime/ExecutionFlowEvent.js";
export { freezeDeep } from "../../diagram/model/DiagramImmutability.js";
export { restoreDiagramModel } from "../../diagram/model/DiagramModelPacket.js";
export { getDiagramNodes, findDiagramNodeAtLocation } from "../../diagram/model/DiagramLocations.js";
export { locateInDrawnRevision } from "../../diagram/model/DiagramRevisionDrift.js";
export { DIAGRAM_EDGE_RELATIONS, DIAGRAM_NODE_ROLES, getDiagramIdentity, isDiagramLoopFeedback, isDiagramLoopHead, isEditableDiagramEntity,
    getDiagramEdges, findDiagramEntityByIdentity } from "../../diagram/model/DiagramEditableIdentity.js";
export { createDiagramPlaybackTrace, INCLUDED_FILE_STEP, findDiagramExecutionNode, projectDiagramExecutionEdges,
    relocateDiagramPlaybackStep } from "../../diagram/execution/DiagramExecutionProjection.js";
