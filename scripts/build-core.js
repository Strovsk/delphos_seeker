const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const crate = path.join(root, "core");
const executable = process.platform === "win32" ? "delphos-core.exe" : "delphos-core";
const target = path.join(root, "dist", "core", `${process.platform}-${process.arch}`);

try {
  execFileSync("cargo", ["build", "--release", "--locked"], { cwd: crate, stdio: "inherit" });
} catch (error) {
  console.error(
    error.code === "ENOENT"
      ? "Rust not found. On Fedora: sudo dnf install cargo gcc"
      : "The core build failed."
  );
  process.exit(1);
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const [, version] = fs.readFileSync(path.join(crate, "Cargo.toml"), "utf8").match(/^version = "(.+)"$/m);
const manifest = {
  version,
  commit: git("rev-parse", "HEAD"),
  uncommittedChanges: git("status", "--porcelain", "--", "core") !== "",
  builtAt: new Date().toISOString(),
};

fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(path.join(crate, "target", "release", executable), path.join(target, executable));
fs.writeFileSync(path.join(target, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Core ${version} ready at ${path.relative(root, target)}`);
