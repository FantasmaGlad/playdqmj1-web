import { execFileSync } from "node:child_process";

const INPUTS = ["apex/", "public/", "src/"];
const IGNORED = "!! ";

export function uncommittedFiles(repository) {
  const status = ["status", "--porcelain", "-z", "--untracked-files=all", "--ignored=matching"];
  const entries = execFileSync("git", ["-C", repository, ...status], { encoding: "utf8" }).split("\0");
  return entries.filter((entry) => {
    if (!entry.startsWith(IGNORED)) return entry !== "";
    return INPUTS.some((input) => entry.startsWith(IGNORED + input));
  });
}
