import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { localEntryUrl } from "./local-binding.mjs";

if (!process.argv[2]) { throw new Error("Indica una carpeta aislada con node-gtk ya instalado."); }
const result = spawnSync(process.execPath, [fileURLToPath(new URL("./native-scenarios-validation.mjs", import.meta.url)),
    localEntryUrl(resolve(process.argv[2]))], { encoding: "utf8", windowsHide: true, timeout: 180000 });
process.stdout.write(result.stdout ?? ""); process.stderr.write(result.stderr ?? "");
if (result.error) { console.error(result.error); }
process.exitCode = result.status === 0 && !result.error ? 0 : 1;
