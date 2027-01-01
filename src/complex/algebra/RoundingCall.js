import { roundingOf } from "../../standard-library/Rounding.js";
import { InternalCall } from "./InternalCall.js";

/** Un redondeo, del motor o de la biblioteca: cambia el valor en menos de una unidad. */
export function isRounding(name) {
    return name === InternalCall.FLOOR || name === InternalCall.CEILING || roundingOf(name) != null;
}
