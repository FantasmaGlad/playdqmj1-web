import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

rmSync("build/js", { recursive: true, force: true });
execFileSync("./node_modules/.bin/tsc", [], { stdio: "inherit" });
