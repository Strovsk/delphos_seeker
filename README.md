![Delphos: a triangle of ten connected points inside a circle](./docs/cover.png)

[![CI](https://img.shields.io/github/actions/workflow/status/Strovsk/delphos_seeker/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Strovsk/delphos_seeker/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Strovsk/delphos_seeker?style=for-the-badge&color=111111)](https://github.com/Strovsk/delphos_seeker/releases/latest)
![VS Code](https://img.shields.io/badge/VS_Code-1.85%2B-111111?style=for-the-badge)
![Rust](https://img.shields.io/badge/Rust-core-111111?style=for-the-badge&logo=rust&logoColor=ffffff)

# Delphos

**English** · [Português](./README.pt-BR.md)

> Ask your code where it leads.

Delphos reads a codebase and draws it as a graph of **gravitational nodes**: every file is a body, every import is a
force. The more connections a file has, the bigger it gets and the more room it takes among the others.

It comes in two parts:

- **the VS Code extension**, which draws the graph;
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

**3. Draw the graph.** Right-click a file in the Explorer and pick **Graph from this file**. For the whole project, open
the command palette and run **Delphos: Index the whole workspace**.

## Using the graph

| To… | Do this |
|---|---|
| zoom and move | scroll, and drag the background |
| see a file's details, and open it | click its node |
| switch between tree and graph | first select in the top bar |
| find a file | search box in the top bar |
| filter by role, such as `#react_component` | **Filters** panel |
| color files by framework | framework select, automatic by default |

## What it reads

| | File graph | Call trees (core only) |
|---|---|---|
| TypeScript (`.ts`, `.tsx`) | yes | yes |
| Python | yes | not yet |
| PHP | not yet | yes |

It recognizes the roles of files in Next.js, React, NestJS and Laravel, including hexagonal and modular Laravel projects.

HTTP calls and API clients show up as nodes too. To name the services behind them, add a `graph.config.json` to the root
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
