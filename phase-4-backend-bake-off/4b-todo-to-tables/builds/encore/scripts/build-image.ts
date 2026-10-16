// Builds the production Docker image with Encore's self-hosting build
// (`encore build docker`), for this machine's architecture. The image holds
// no environment-specific configuration: `npm start` supplies it.
//
// Note: with Encore 1.58.6, `encore build docker` hangs inside a
// `git worktree` checkout; run it from an ordinary clone.
import { execFileSync } from "node:child_process";
import { IMAGE } from "./image.ts";

const arch = process.arch === "arm64" ? "arm64" : "amd64";
execFileSync("encore", ["build", "docker", "--arch", arch, "--base", "node:slim", "--skip-config", IMAGE], {
  stdio: "inherit",
});
console.log(`built ${IMAGE}`);
