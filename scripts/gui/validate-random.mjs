// Uso: node scripts/gui/validate-random.mjs <carpeta con node-gtk> [semilla] [operaciones]
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { localEntryUrl } from "./local-binding.mjs";

const [folder, ...options] = process.argv.slice(2);
if (!folder) { throw new Error("Indica una carpeta aislada con node-gtk ya instalado."); }
const result = spawnSync(process.execPath, [fileURLToPath(new URL("./native-random-validation.mjs", import.meta.url)),
    localEntryUrl(resolve(folder)), ...options], { encoding: "utf8", windowsHide: true, timeout: 180_000 });
process.stdout.write(result.stdout ?? ""); process.stderr.write(result.stderr ?? "");
if (result.error) { console.error(result.error); }
// Un CRITICAL de GTK es una llamada que no debió hacerse, aunque el resultado parezca correcto.
const complained = /-CRITICAL \*\*/u.test(result.stderr ?? "");
if (complained) { console.error("GTK avisó de una llamada incorrecta."); }
process.exitCode = result.status === 0 && !result.error && !complained ? 0 : 1;
