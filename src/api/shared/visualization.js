// Esquemas y casos de uso de visualización compartidos.
export { GenerateDiagramUseCase } from "../../application/usecases/GenerateDiagramUseCase.js";
export {
    DIAGRAM_DELETE_IMPACTS,
    DIAGRAM_EDITABLE_FIGURES,
    DIAGRAM_ENTITY_TYPES,
    DIAGRAM_NODE_EDIT_OPERATIONS,
    DIAGRAM_STRUCTURAL_FIGURES
} from "../../diagram/editing/DiagramEditSchema.js";
export { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";
export { normalizeExecutionFlow } from "../../runtime/ExecutionFlowEvent.js";
export { createDefaultDiagram } from "../../diagram/model/DefaultDiagram.js";
export { DiagramModelProjector } from "../../diagram/model/DiagramModelProjector.js";
export { freezeDeep } from "../../diagram/model/DiagramImmutability.js";
export { restoreDiagramModel } from "../../diagram/model/DiagramModelPacket.js";
export { getDiagramNodes, findDiagramNodeAtLocation, shiftSourceLocation, localizeSourceLocation } from "../../diagram/model/DiagramLocations.js";
export { locateInDrawnRevision } from "../../diagram/model/DiagramRevisionDrift.js";
export { DIAGRAM_EDGE_RELATIONS, DIAGRAM_NODE_ROLES, getDiagramIdentity, isDiagramLoopFeedback, isDiagramLoopHead, isEditableDiagramEntity,
    getDiagramEdges, getDiagramEntities, findDiagramEntityByIdentity } from "../../diagram/model/DiagramEditableIdentity.js";
export { createDiagramPlaybackTrace, INCLUDED_FILE_STEP, findDiagramExecutionNode, projectDiagramExecutionEdges,
    relocateDiagramPlaybackStep } from "../../diagram/execution/DiagramExecutionProjection.js";
