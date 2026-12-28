/**
 * El contrato de una función de biblioteca: su firma, sus parámetros y qué hace.
 *
 * @param {string} name
 * @param {ReadonlyArray<{ name: string, description: string }>} parameters
 * @param {string} returnType uno de `StandardLibraryReturnType`
 * @param {string} documentation
 * @param {object} [details] lo que sólo tienen las funciones de una biblioteca
 */
export function defineFunction(name, parameters, returnType, documentation, details = {}) {
    return {
        [name]: Object.freeze({
            name,
            signature: `${name}(${parameters.map(item => item.name).join(", ")})`,
            parameters: Object.freeze(parameters),
            returnType,
            documentation,
            ...details
        })
    };
}

export function defineParameter(name, description, details = {}) {
    return Object.freeze({ name, description, ...details });
}

/** Los mismos contratos, con la forma que usa la ayuda del editor para cualquier función. */
export function describeForEditor(definitions) {
    return Object.freeze(Object.fromEntries(
        Object.values(definitions).map(({ name, signature, parameters, documentation, returnType, returnLabel }) => [
            name,
            Object.freeze({
                name,
                signature,
                parameters: Object.freeze(parameters.map(item => item.name)),
                // Cuántos argumentos hacen falta, si alguno se puede omitir.
                ...(parameters.some(item => item.isOptional) ? { minimum: parameters.filter(item => !item.isOptional).length } : {}),
                parameterDocumentation: Object.freeze(parameters.map(item => item.description)),
                documentation,
                returnType,
                ...(returnLabel == null ? {} : { returnLabel })
            })
        ])
    ));
}
