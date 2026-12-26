import { GUI_DOMAINS, getGuiOwnEntry } from "../../standard-library/gui/GuiContract.js";
import { GUI_COMPONENTS, getGuiComponentDefinition } from "../../standard-library/gui/GuiComponentCatalog.js";
import { GUI_FUNCTION_DEFINITIONS } from "../../standard-library/gui/GuiFunctionCatalog.js";
import { GUI_ERROR_MESSAGES, GuiContractError } from "../../standard-library/gui/GuiErrors.js";
import { getGuiRuntimeValidationSource } from "../../standard-library/gui/GuiContractValidation.js";
import { createGuiBaseRuntime } from "./GuiBaseRuntime.js";
import { createGuiControlsAdapter } from "./GuiControlsAdapter.js";
import { createGuiModelsAdapter } from "./GuiModelsAdapter.js";
import { createGuiCompositesAdapter } from "./GuiCompositesAdapter.js";
import { createGuiInputComposites } from "./GuiInputComposites.js";
import { createGuiSectionComposites } from "./GuiSectionComposites.js";
import { createGuiMenuComposites } from "./GuiMenuComposites.js";
import { createGuiNavigationComposites } from "./GuiNavigationComposites.js";
import { createGuiTreeComposites } from "./GuiTreeComposites.js";
import { createGuiRelations } from "./GuiRelations.js";
import { createGuiTheme } from "./GuiTheme.js";
import { createGuiWidgetsAdapter } from "./GuiWidgetsAdapter.js";
import { createGuiWindowsAdapter } from "./GuiWindowsAdapter.js";
import { createGuiEventsAdapter } from "./GuiEventsAdapter.js";
import { createGuiDialogsAdapter } from "./GuiDialogsAdapter.js";
import { createGuiEventLoop } from "./GuiEventLoop.js";
import { createGuiResponses } from "./GuiResponses.js";
import { GuiFunctionName } from "../../standard-library/LibraryNames.js";

/** Una sola implementación, autocontenida tanto en JS temporal como exportado. */
export function getGuiRuntimeFactorySource() {
    // Costos, textos de ayuda y trazabilidad pertenecen al análisis y al editor.
    const parameters = list => list.map(({ name, domain }) => ({ name, domain }));
    const project = (entries, projection) => Object.fromEntries(
        Object.entries(entries).map(([name, entry]) => [name, projection(entry)]));
    const runtimeDefinitions = project(GUI_FUNCTION_DEFINITIONS, definition => ({
        kind: definition.kind, componentType: definition.componentType, arity: definition.arity,
        parameters: parameters(definition.parameters),
        constraints: definition.constraints.filter(rule => rule.kind === "ordered-range")
    }));
    const runtimeComponents = project(GUI_COMPONENTS, component => ({
        profile: component.profile, children: component.children, anchor: component.anchor, owner: component.owner,
        properties: project(component.properties, ({ domain, readDomain, read, write }) => ({ domain, readDomain, read, write })),
        events: project(component.events, ({ parameters: list, backend, notifies, payload, returnPolicy }) =>
            ({ parameters: parameters(list), backend, notifies, payload, returnPolicy })),
        actions: project(component.actions, () => true)
    }));
    return `async function(binding, options) {
        // Las funciones serializadas usan estos nombres con el mismo identificador.
        const GuiFunctionName = ${JSON.stringify(GuiFunctionName)};
        const GUI_DOMAINS = ${JSON.stringify(GUI_DOMAINS)};
        const GUI_COMPONENTS = ${JSON.stringify(runtimeComponents)};
        const GUI_FUNCTION_DEFINITIONS = ${JSON.stringify(runtimeDefinitions)};
        const GUI_ERROR_MESSAGES = ${JSON.stringify(GUI_ERROR_MESSAGES)};
        ${getGuiOwnEntry.toString()}
        ${getGuiComponentDefinition.toString()}
        const GuiContractError = (${GuiContractError.toString()});
        ${getGuiRuntimeValidationSource()}
        try {
            return await (${createGuiBaseRuntime.toString()})(binding, options, {
                GUI_COMPONENTS, GuiContractError, assertGuiArgumentDomains, assertGuiNewIdentifier,
                requireGuiProperty, assertGuiPropertyDomain, requireGuiEvent, requireGuiAction, isGuiValueInDomain,
                createControls: (${createGuiControlsAdapter.toString()}),
                createModels: (${createGuiModelsAdapter.toString()}),
                createComposites: (${createGuiCompositesAdapter.toString()}),
                createInputs: (${createGuiInputComposites.toString()}),
                createSections: (${createGuiSectionComposites.toString()}),
                createMenus: (${createGuiMenuComposites.toString()}),
                createNavigation: (${createGuiNavigationComposites.toString()}),
                createTrees: (${createGuiTreeComposites.toString()}),
                createRelations: (${createGuiRelations.toString()}),
                createTheme: (${createGuiTheme.toString()}),
                createWidgets: (${createGuiWidgetsAdapter.toString()}),
                createWindows: (${createGuiWindowsAdapter.toString()}),
                createEvents: (${createGuiEventsAdapter.toString()}),
                createDialogs: (${createGuiDialogsAdapter.toString()}),
                createResponses: (${createGuiResponses.toString()}),
                createEventLoop: (${createGuiEventLoop.toString()})
            });
        } catch (cause) {
            const error = cause instanceof GuiContractError ? cause : new GuiContractError("CLRS_GUI_NATIVE_OPERATION_FAILED");
            error.name = "CLRSUserError";
            throw error;
        }
    }`;
}
