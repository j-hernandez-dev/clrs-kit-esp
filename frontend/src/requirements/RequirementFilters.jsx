import { useState } from "react";

import { countFilters, listFilterGroups, NO_FILTERS, toggleFilter } from "../../../src/api/shared/requirements.js";
import Icon from "../icons/Icon.jsx";

const PANEL_ID = "requirement-filters";

/**
 * Los filtros, plegados al abrir la ventana. Plegados también dicen cuántos hay
 * y cuántos requisitos quedan.
 */
export default function RequirementFilters({ requirements, shownCount, filters, onChange }) {
    const [isOpen, setOpen] = useState(false);
    const active = countFilters(filters);

    return (
        <section className={isOpen ? "requirement-filters open" : "requirement-filters"} aria-label="Filtros">
            <div className="filters-header">
                <button
                    type="button"
                    className="filters-toggle"
                    aria-expanded={isOpen}
                    aria-controls={PANEL_ID}
                    onClick={() => setOpen(!isOpen)}
                >
                    <Icon name="chevron-right" />
                    <span>{active === 0 ? "Filtros" : `Filtros (${active})`}</span>
                    {active > 0 && <small>· {shownCount} de {requirements.length}</small>}
                </button>
                {active > 0 && (
                    <button
                        type="button"
                        className="filters-clear"
                        title="Quitar todos los filtros"
                        onClick={() => onChange(NO_FILTERS)}
                    >
                        Limpiar
                    </button>
                )}
            </div>

            <div id={PANEL_ID} className="filters-panel" hidden={!isOpen}>
                <input
                    type="search"
                    className="filters-search"
                    value={filters.text}
                    placeholder="Buscar requisito…"
                    aria-label="Buscar en el identificador, el nombre y la descripción"
                    title="Busca en el identificador, el nombre y la descripción"
                    onChange={event => onChange({ ...filters, text: event.target.value })}
                />

                {isOpen && listFilterGroups(requirements, filters).map(({ name, title, options }) => (
                    <fieldset key={name}>
                        <legend>{title}</legend>
                        {options.map(({ value, count, isChosen }) => (
                            <label key={value} className="filters-option" title={value}>
                                <input
                                    type="checkbox"
                                    checked={isChosen}
                                    onChange={() => onChange(toggleFilter(filters, name, value))}
                                />
                                <span>{value}</span>
                                <small>{count}</small>
                            </label>
                        ))}
                    </fieldset>
                ))}
            </div>
        </section>
    );
}
