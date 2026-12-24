#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sequelizeCliPath = path.join(projectRoot, "node_modules", ".bin", "sequelize-cli");

/**
 * Ejecuta un comando y termina el proceso si falla.
 *
 * @param {string} command
 * @param {string[]} args
 * @returns {void}
 */
function runOrExit(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    console.error("No se pudo ejecutar el comando de arranque:", result.error);
    process.exit(1);
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log("Ejecutando migraciones de base de datos...");
runOrExit(sequelizeCliPath, ["db:migrate"]);

console.log("Iniciando API...");
runOrExit(process.execPath, [path.join(projectRoot, "dist", "index.js")]);
