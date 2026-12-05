// Prints the install commands from the README: the lines of fenced `bash` blocks that sit between the
// "## Install" heading and the next "## " heading, without blank lines and comments. The container smoke
// script runs exactly these. A command that must NOT be run by it (it needs a real file or a real secret)
// goes in a fence tagged `sh`, not `bash`.
import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

export function extractInstallCommands(markdown) {
  const commands = [];
  let inInstall = false;
  let fence = null; // null: outside a fence; otherwise the language tag of the open fence
  for (const line of markdown.split(/\r?\n/)) {
    const opening = /^\s*```\s*([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fence !== null) {
      if (/^\s*```\s*$/.test(line)) fence = null;
      else if (inInstall && fence === "bash") {
        const text = line.trim();
        if (text !== "" && !text.startsWith("#")) commands.push(text);
      }
      continue;
    }
    if (opening) {
      fence = opening[1];
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (heading && heading[1].length === 2) inInstall = heading[2] === "Install";
  }
  return commands;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? "README.md";
  for (const command of extractInstallCommands(readFileSync(file, "utf8"))) process.stdout.write(command + "\n");
}
