#!/usr/bin/env node
// Runs the Next.js CLI with its anonymous usage telemetry switched off,
// on every OS (an inline `NEXT_TELEMETRY_DISABLED=1 next dev` does not
// work in Windows cmd). The Docker image already sets the same flag.
// To opt back in, run with ALLOW_NEXT_TELEMETRY=1.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const env = { ...process.env };
if (env.ALLOW_NEXT_TELEMETRY !== "1") env.NEXT_TELEMETRY_DISABLED = "1";

const child = spawn(
  process.execPath,
  [require.resolve("next/dist/bin/next"), ...process.argv.slice(2)],
  { stdio: "inherit", env }
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
