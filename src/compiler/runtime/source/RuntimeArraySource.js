// Arreglos CLRS de dimensiones dinámicas.
export function buildRuntimeArrays(programKey) {
    return `    function cre_array_${programKey}(array, dimensions, size = 1) {
        try {
            array[0];
            if(typeof array === "string"
                || typeof array === "number"\u0020
                || typeof array === "boolean") {throw new Error("");}
            return array;
        } catch (error) {
            if (dimensions <= 0) {
                return undefined;
            }

            const arr = new Array();

            // Desde Node 26, console.log escribe «Proxy([…])» si el arreglo no
            // indica qué mostrar.
            Object.defineProperty(arr, Symbol.for("nodejs.util.inspect.custom"), { value: () => arr });

            return new Proxy(arr, {

                get(target, prop) {

                    if (isIndex_${programKey}(prop)) {

                        const index = Number(prop);

                        if (target[index] === undefined) {
                            target[index] = cre_array_${programKey}(dimensions - 1, size);
                        }

                        return target[index];
                    }

                    return target[prop];
                },

                set(target, prop, value) {

                    if (isIndex_${programKey}(prop)) {
                        const index = Number(prop);

                        if (target[index] === undefined) {
                            target[index] = cre_array_${programKey}(dimensions - 1, size);
                        }

                        target[index] = value;
                        return true;
                    }

                    target[prop] = value;
                    return true;
                }
            });
        }
    }

function isIndex_${programKey}(prop) {
    return typeof prop === "string" && /^[0-9]+$/.test(prop);
}

`;
}
