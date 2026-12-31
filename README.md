![Delphos: a triangle of ten connected points inside a circle](./docs/cover.png)

[![CI](https://img.shields.io/github/actions/workflow/status/Strovsk/delphos_seeker/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Strovsk/delphos_seeker/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Strovsk/delphos_seeker?style=for-the-badge&color=111111)](https://github.com/Strovsk/delphos_seeker/releases/latest)
![VS Code](https://img.shields.io/badge/VS_Code-1.85%2B-111111?style=for-the-badge)
![Rust](https://img.shields.io/badge/Rust-core-111111?style=for-the-badge&logo=rust&logoColor=ffffff)

# Delphos

**English** · [Português](./README.pt-BR.md)

> Ask your code where it leads.

Delphos reads a codebase and shows, for the file you are in, **who calls it and what it calls**, all the way up to the
route or page where each flow starts. It also draws the whole project as a field of **gravitational nodes**: the more
links a file has, the bigger it gets.

![Delphos in VS Code: the call tree of a file](./docs/extension.png)

It comes in two parts:

- **the VS Code extension**, which draws the trees and the graph;
- **the core**, a Rust executable that reads the code. It also works on its own, and other tools can use it.

Everything runs on your machine. Delphos does not send your code anywhere.

## Get started

You need VS Code 1.85 or newer, on Linux (glibc 2.34+) or macOS, x64 or arm64.

**1. Install the extension**

```bash
curl -LO https://github.com/Strovsk/delphos_seeker/releases/latest/download/delphos.vsix
code --install-extension delphos.vsix
```

**2. Open your project** in VS Code.

**3. Open the call tree.** Right-click a file in the Explorer and pick **Call tree of this file**, or run **Delphos: Open
call tree** in the command palette. The panel stays beside your code and follows the file you are editing.

## Using it

| View | What it shows |
|---|---|
| **Tree** | left to right: callers, the file and what it calls |
| **Layers** | top to bottom, with one lane per file type (component, hook, service…) |
| **Gravity** | the whole project; click a file to build its tree |

| To… | Do this |
|---|---|
| follow a single flow | pick it in **Flows**; the eye hides everything else |
| find a file, function or route | `Ctrl+F` in the panel |
| see where a call happens | click its node and look at the footer |
| change the center of the tree | **Focus on this file** |
| see only what you changed in Git | **Only changes** |
| move and zoom | drag, and `Ctrl` + wheel |

Each flow has its own geometric shape, so you can tell them apart without colors. The panel is black on white in light
themes and white on black in dark ones.

There is also a detailed import graph, with HTTP calls, links and filters by tag such as `#react_component`: run
**Delphos: Index the whole workspace**, or pick **Graph from this file** in the Explorer.

## What it reads

| | Gravity and import graph | Call tree and layers |
|---|---|---|
| TypeScript (`.ts`, `.tsx`) | yes | yes |
| Python | yes | not yet |
| PHP | not yet | yes |

It recognizes the roles of files in Next.js, React, NestJS and Laravel, including hexagonal and modular Laravel projects.

In the import graph, HTTP calls and API clients show up as nodes too. To name the services behind them, add a `graph.config.json` to the root
of your project:

```json
{
  "gateways": [
    {
      "pattern": "^https?://api\\.acme\\.internal/(?<repository>[a-z0-9-]+)",
      "company": "acme",
      "repositoryGroup": "repository"
    }
  ]
}
```

## Using the core on its own

Each [release](https://github.com/Strovsk/delphos_seeker/releases/latest) also has the core for each system, such as
`delphos-core-linux-x64`. It reads one JSON request per line and answers the same way:

```bash
chmod +x delphos-core-linux-x64
echo '{"id":1,"method":"openProject","params":{"projectRoot":"/path/to/project"}}' | ./delphos-core-linux-x64
```

Methods: `version`, `openProject`, `filesChanged`, `closeProject`, `detectFramework`, `flows`, `unlinkedCalls` and
`index`.

## Developing

You need Node.js, Rust and a C compiler.

```bash
npm install
npm run build:core
npm run watch
```

Then press **F5** in VS Code. A second window opens with the extension loaded.

| To… | Run |
|---|---|
| test the core | `cargo test` in `core/` |
| check types and style | `npm run compile` and `npm run lint` |
| build `dist/delphos.vsix` for your system | `npm run package` |

**Releasing:** set the same new version in `core/Cargo.toml` and `package.json`, run `cargo check` in `core/` and
`npm install` to update the lock files, and push to `main`. CI runs the tests, builds the core for the four systems,
packs the `.vsix` and creates the release.

Design decisions are in [`spec/arch/architecture.md`](./spec/arch/architecture.md).

---

<p align="center"><sub>🐇 The Strovsk's March Hare Was Here</sub></p>
