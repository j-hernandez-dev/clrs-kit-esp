import { CODE_LINKS, groupLinks, NO_ID, NO_NAME, outcomeOf, splitRequirementIds, titleOf } from "../../../src/api/shared/requirements.js";

/** La ficha de un requisito. */
export default function RequirementSheet({ requirement, keys, onShow, onOpen }) {
    const { key, id, type, name, fileName, line, target, description, tables, links } = requirement;
    const place = `${fileName}, línea ${line}`;
    // Lo escrito en `#dependencias` nombra otros requisitos de la ventana.
    const linkIds = text => splitRequirementIds(text, keys).map((part, index) => part.isId
        ? <button key={index} type="button" className="report-link" onClick={() => onShow(keys.get(part.text))}>{part.text}</button>
        : part.text);

    return (
        <section className="requirement" data-section={key} tabIndex={-1} aria-label={titleOf(requirement)}>
            <header className="requirement-header">
                <div>
                    <span className="eyebrow">{type ?? "Identificador no válido"}</span>
                    <h2>
                        <span className="requirement-id">{id ?? NO_ID}</span>
                        {name ?? NO_NAME}
                    </h2>
                    <small>{place}</small>
                </div>
                <button
                    type="button"
                    className="ui-button ui-button-primary"
                    title={`Ir a ${place}`}
                    aria-label={`Ir a la declaración de ${titleOf(requirement)}, en ${place}`}
                    onClick={() => onOpen(target)}
                >
                    Ir
                </button>
            </header>

            <div className="requirement-description">
                <Value blocks={description} />
            </div>

            {tables.map(({ title, columns, rows }, index) => (
                <SheetTable key={index} title={title} columns={columns}>
                    {rows.map(({ label, attribute, value }, row) => (
                        <SheetRow key={row} attribute={attribute}>
                            <Value blocks={value} renderText={label === "dependencias" ? linkIds : undefined} />
                        </SheetRow>
                    ))}
                </SheetTable>
            ))}

            {links.length > 0 && (
                <SheetTable title={CODE_LINKS.title} columns={CODE_LINKS.columns}>
                    {groupLinks(links).map(({ attribute, links: items }) => (
                        <SheetRow key={attribute} attribute={attribute}>
                            <ul className="requirement-links">
                                {items.map(link => (
                                    <li key={link.target}>
                                        <button type="button" className="report-link" onClick={() => onOpen(link.target)}>
                                            {link.name}
                                        </button>
                                        <small>{link.fileName}, línea {link.line}</small>
                                        {link.result && (
                                            <span className={`requirement-result ${outcomeOf(link.result) ?? ""}`.trim()}>{link.result}</span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </SheetRow>
                    ))}
                </SheetTable>
            )}
        </section>
    );
}

function SheetTable({ title, columns, children }) {
    return (
        <>
            {title && <h3>{title}</h3>}
            <table>
                <thead>
                    <tr>{columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr>
                </thead>
                <tbody>{children}</tbody>
            </table>
        </>
    );
}

function SheetRow({ attribute, children }) {
    return (
        <tr>
            <th scope="row">{attribute}</th>
            <td>{children}</td>
        </tr>
    );
}

function Value({ blocks, renderText = text => text }) {
    return blocks.map((block, index) => block.kind === "list"
        ? <ul key={index}>{block.items.map((item, position) => <li key={position}>{renderText(item)}</li>)}</ul>
        : <p key={index}>{renderText(block.text)}</p>);
}
