import { createWorkspaceCapabilities } from "../../extension/security/WorkspaceCapabilities.js";

export const trustedTestCapabilities = createWorkspaceCapabilities({ isTrusted: true });
