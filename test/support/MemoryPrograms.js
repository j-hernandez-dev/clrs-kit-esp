/** Programas con `clrs.lib.mem`. */
export const MEM = "incluir \"clrs.lib.mem\"\n";
export const main = (...lines) => `Principal()\n${lines.map(line => `    ${line}`).join("\n")}\n`;
