import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/**
 * Relaciones entre componentes: contener a un hijo, acompañar a un destino y depender de una
 * ventana. El catálogo dice cuáles admite cada tipo.
 */
export function createGuiRelations({ GUI_COMPONENTS, get, fail, nativeInteger, detachListChild, composites }) {
    const { CONTAIN, REMOVE_CHILD, APPEND_CHILD, PREPEND_CHILD, PLACE, ADD_SECTION } = GuiFunctionName;
    const profileOf = record => GUI_COMPONENTS[record.type].profile;
    const remove = (parent, child) => {
        if (child.parent !== parent.id) { fail("CLRS_GUI_CHILD_NOT_FOUND"); }
        if (GUI_COMPONENTS[parent.type].children.capacity === "single") { parent.native.setChild(null); }
        else if (composites.removeChild(parent, child)) { /* Se retiró junto con su título. */ }
        else if (parent.type === "ListBox") { detachListChild(parent, child); }
        else { parent.native.remove(child.native); }
        parent.children.delete(child.id); child.parent = null;
    };
    const requireFree = (parent, child) => {
        const { capacity, accepts } = GUI_COMPONENTS[parent.type].children;
        if (accepts === "visual" ? profileOf(child) !== "visual" : !accepts.includes(child.type)) {
            fail("CLRS_GUI_WRONG_COMPONENT_TYPE");
        }
        // Un menú no es un widget: su único padre es la barra que lo muestra.
        if (child.parent !== null || (profileOf(child) === "visual" && child.native.getParent() !== null)
            || (capacity === "single" && parent.children.size)) {
            fail("CLRS_GUI_PARENT_CONFLICT");
        }
        for (let ancestor = parent; ancestor; ancestor = ancestor.parent === null ? null : get(ancestor.parent)) {
            if (ancestor === child) { fail("CLRS_GUI_PARENT_CONFLICT"); }
        }
    };
    const insert = {
        [CONTAIN]: (parent, child) => { parent.native.setChild(child.native); },
        [APPEND_CHILD]: (parent, child) => { if (!composites.insertChild(parent, child, false)) { parent.native.append(child.native); } },
        [PREPEND_CHILD]: (parent, child) => { if (!composites.insertChild(parent, child, true)) { parent.native.prepend(child.native); } },
        [ADD_SECTION]: (parent, child, args) => { composites.addSection(parent, args[1], child); },
        [PLACE](parent, child, args) {
            const [column, row, width, height] = args.slice(2).map(nativeInteger);
            nativeInteger(column + width); nativeInteger(row + height);
            parent.native.attach(child.native, column, row, width, height);
        }
    };
    return {
        /** Las acciones que cambian los hijos de un contenedor; nulo si es otra. */
        action(parent, name, args) {
            if (name !== REMOVE_CHILD && !Object.hasOwn(insert, name)) { return null; }
            const child = get(args[name === ADD_SECTION ? 2 : 1]);
            if (name === REMOVE_CHILD) { remove(parent, child); }
            else {
                requireFree(parent, child);
                insert[name](parent, child, args);
                parent.children.add(child.id); child.parent = parent.id;
            }
            composites.childrenChanged(parent);
            return { value: undefined };
        },
        // Anclar no cambia el padre del destino, y termina cuando el destino se cierra.
        requireTarget(type, id) {
            const target = get(id);
            if (profileOf(target) === "resource") { fail("CLRS_GUI_WRONG_COMPONENT_TYPE"); }
            if (target.anchored.has(type)) { fail("CLRS_GUI_TARGET_CONFLICT"); }
            return target;
        },
        requireOwner(id) {
            const owner = id === null ? null : get(id);
            if (owner && profileOf(owner) !== "window") { fail("CLRS_GUI_WRONG_COMPONENT_TYPE"); }
            return owner;
        }
    };
}
