import {
    getAvailableThemes
} from "../themes/ThemeManager.js";
import {
    DIRECTIONS
} from "../config/Directions.js";
import {
    CONNECTION_STYLES
} from "../config/ConnectionStyles.js";
import Select from "../controls/Select.jsx";
import Icon from "../icons/Icon.jsx";
import { LibraryModule } from "../../../src/api/shared/standard-library.js";

export default function PreviewToolbar({
    theme,
    direction,
    connectionStyle,
    scopes,
    scopeId,
    searchQuery,
    searchResultCount,
    searchResultIndex,
    showMinimap,
    canFitSelection,
    onThemeChange,
    onDirectionChange,
    onConnectionStyleChange,
    onScopeChange,
    onSearchChange,
    onPreviousResult,
    onNextResult,
    onFitAll,
    onFitSelection,
    onToggleMinimap,
    onCreateFunction,
    onSaveDocument,
    onExportDiagram,
    editPending = false,
    canCreateFunction = true,
    onCreateStructure = null,
    canUseMemory = false
}) {
    const themes =
        getAvailableThemes();
    const directions = [
        {
            value: DIRECTIONS.VERTICAL,
            label: "⇅ Vertical"
        },
        {
            value: DIRECTIONS.HORIZONTAL,
            label: "⇄ Horizontal"
        }
    ];
    const connectionStyles = [
        {
            value:
                CONNECTION_STYLES.CURVED,
            label: "↷ Curvo"
        },
        {
            value:
                CONNECTION_STYLES.STRAIGHT,
            label: "↘ Lineal"
        },
        {
            value:
                CONNECTION_STYLES.ORTHOGONAL,
            label: "↴ Ortogonal"
        }
    ];
    const resultLabel =
        searchQuery === ""
            ? ""
            : searchResultCount > 0
                ? `${searchResultIndex + 1}/${searchResultCount}`
                : "0/0";

    const handleSearchKeyDown = event => {
        if (event.key === "Enter") {
            event.preventDefault();

            if (event.shiftKey) {
                onPreviousResult();
            } else {
                onNextResult();
            }
        }

        if (event.key === "Escape") {
            onSearchChange("");
        }
    };

    return (
        <div className="diagram-toolbar">
            <select
                className="ui-select toolbar-select"
                value={theme}
                aria-label="Tema del diagrama"
                title="Tema del diagrama"
                onChange={event =>
                    onThemeChange(
                        event.target.value
                    )
                }
            >
                {themes.map(option => (
                    <option
                        key={option.id}
                        value={option.id}
                    >
                        {option.name}
                    </option>
                ))}
            </select>

            <select
                className="ui-select toolbar-select"
                value={direction}
                aria-label="Dirección del diagrama"
                title="Dirección del diagrama"
                onChange={event =>
                    onDirectionChange(
                        event.target.value
                    )
                }
            >
                {directions.map(option => (
                    <option
                        key={option.value}
                        value={option.value}
                    >
                        {option.label}
                    </option>
                ))}
            </select>

            <select
                className="ui-select toolbar-select toolbar-connection-select"
                value={connectionStyle}
                aria-label="Estilo de conexiones"
                title="Estilo de conexiones"
                onChange={event =>
                    onConnectionStyleChange(
                        event.target.value
                    )
                }
            >
                {connectionStyles.map(option => (
                    <option
                        key={option.value}
                        value={option.value}
                    >
                        {option.label}
                    </option>
                ))}
            </select>

            <Select
                className="toolbar-select toolbar-scope-select"
                value={scopeId}
                options={scopes.map(scope => ({
                    value: scope.id,
                    label: scope.label
                }))}
                aria-label="Flujo visible"
                title="Mostrar el diagrama completo o aislar un flujo"
                onChange={onScopeChange}
            />

            <div className="toolbar-search">
                <input
                    className="toolbar-input"
                    type="search"
                    value={searchQuery}
                    placeholder="Buscar nodo…"
                    aria-label="Buscar nodo del diagrama"
                    onChange={event =>
                        onSearchChange(
                            event.target.value
                        )
                    }
                    onKeyDown={
                        handleSearchKeyDown
                    }
                />
                <span
                    className="toolbar-counter"
                    aria-live="polite"
                >
                    {resultLabel}
                </span>
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={
                        searchResultCount === 0
                    }
                    aria-label="Coincidencia anterior"
                    title="Coincidencia anterior (Mayús+Enter)"
                    onClick={onPreviousResult}
                >
                    <Icon name="arrow-up" />
                </button>
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={
                        searchResultCount === 0
                    }
                    aria-label="Coincidencia siguiente"
                    title="Coincidencia siguiente (Enter)"
                    onClick={onNextResult}
                >
                    <Icon name="arrow-down" />
                </button>
            </div>

            <div className="toolbar-actions">
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={
                        editPending ||
                        !onSaveDocument
                    }
                    aria-label="Guardar archivo CLRS enlazado"
                    title="Guardar los cambios del archivo CLRS enlazado"
                    onClick={onSaveDocument}
                >
                    <Icon name="save" />
                </button>
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={!onExportDiagram}
                    aria-label="Exportar diagrama de flujo"
                    title="Exportar diagrama de flujo"
                    onClick={onExportDiagram}
                >
                    <Icon name="export" />
                </button>
                <span className="toolbar-separator" aria-hidden="true" />
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={
                        editPending ||
                        !canCreateFunction ||
                        !onCreateFunction
                    }
                    aria-label="Crear un subproceso o función"
                    title={
                        canCreateFunction
                            ? "Crea un subproceso / función"
                            : "Abre el diagrama del documento completo para crear funciones"
                    }
                    onClick={onCreateFunction}
                >
                    <Icon name="create-subprocess" />
                </button>
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={
                        editPending ||
                        !canCreateFunction ||
                        !canUseMemory ||
                        !onCreateStructure
                    }
                    aria-label="Crear un tipo de dato / estructura"
                    title={
                        !canCreateFunction
                            ? "Abre el diagrama del documento completo para crear tipos de dato"
                            : canUseMemory
                                ? "Crear un tipo de dato / estructura"
                                : `Para crear un tipo de dato / estructura, agrega «${LibraryModule.MEMORY}» en el panel Inclusiones`
                    }
                    onClick={onCreateStructure}
                >
                    <Icon name="create-structure" />
                </button>
                <button
                    className="toolbar-button"
                    type="button"
                    disabled={!canFitSelection}
                    aria-label="Centrar nodo activo"
                    title="Centrar y ajustar el nodo activo"
                    onClick={onFitSelection}
                >
                    <Icon name="center-node" />
                </button>
                <button
                    className="toolbar-button"
                    type="button"
                    aria-label="Ajustar diagrama completo"
                    title="Ajustar el flujo visible"
                    onClick={onFitAll}
                >
                    <Icon name="fit-view" />
                </button>
                <button
                    className={
                        "toolbar-button " +
                        (showMinimap
                            ? "toolbar-button-active"
                            : "")
                    }
                    type="button"
                    aria-pressed={showMinimap}
                    aria-label="Mostrar u ocultar minimapa"
                    title="Mostrar u ocultar minimapa"
                    onClick={onToggleMinimap}
                >
                    <Icon
                        name={showMinimap
                            ? "minimap-filled"
                            : "minimap"}
                    />
                </button>
            </div>
        </div>
    );
}
