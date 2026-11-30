import { acquireExclusiveFileLock } from "../process/ExclusiveFileLock.js";
import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";

export function acquirePrivateRuntimeLock(layout, options = {}) {
    return acquireExclusiveFileLock(layout, {
        ...options,
        assertActive: () => checkGuiCancellation(options.signal),
        timeoutError: () => new GuiDependencyError("CLRS_GUI_DEP_LOCK_TIMEOUT")
    });
}
