import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const dir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(dir, "../../.env");
const rootEnv = existsSync(rootEnvPath) ? dotenv.parse(readFileSync(rootEnvPath, "utf8")) : {};
const childEnv = { ...process.env };
if (rootEnv.INTERNAL_AI_KEY) childEnv.INTERNAL_AI_KEY = rootEnv.INTERNAL_AI_KEY;
const win = process.platform === "win32";
const venv = win
  ? path.join(dir, ".venv", "Scripts", "python.exe")
  : path.join(dir, ".venv", "bin", "python");
const py = existsSync(venv) ? venv : win ? "python" : "python3";

const child = spawn(
  py,
  ["-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8002"],
  { cwd: dir, stdio: "inherit", windowsHide: true, env: childEnv },
);
child.on("exit", (code) => process.exit(code ?? 1));
