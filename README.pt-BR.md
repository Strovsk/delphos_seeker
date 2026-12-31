![Delphos: um triângulo de dez pontos ligados dentro de um círculo](./docs/cover.png)

[![CI](https://img.shields.io/github/actions/workflow/status/Strovsk/delphos_seeker/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Strovsk/delphos_seeker/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Strovsk/delphos_seeker?style=for-the-badge&color=111111)](https://github.com/Strovsk/delphos_seeker/releases/latest)
![VS Code](https://img.shields.io/badge/VS_Code-1.85%2B-111111?style=for-the-badge)
![Rust](https://img.shields.io/badge/Rust-núcleo-111111?style=for-the-badge&logo=rust&logoColor=ffffff)

# Delphos

[English](./README.md) · **Português**

> Pergunte ao seu código aonde ele leva.

O Delphos lê uma base de código e a desenha como um grafo de **nós gravitacionais**: cada arquivo é um corpo, cada import
é uma força. Quanto mais ligações um arquivo tem, maior ele fica e mais espaço ocupa entre os outros.

Ele tem duas partes:

- **a extensão do VS Code**, que desenha o grafo;
- **o núcleo**, um executável em Rust que lê o código. Ele também funciona sozinho, e outras ferramentas podem usá-lo.

Tudo roda na sua máquina. O Delphos não envia o seu código para lugar nenhum.

## Começar

Você precisa do VS Code 1.85 ou mais novo, no Linux (glibc 2.34+) ou no macOS, x64 ou arm64.

**1. Instale a extensão**

```bash
curl -LO https://github.com/Strovsk/delphos_seeker/releases/latest/download/delphos.vsix
code --install-extension delphos.vsix
```

**2. Abra o seu projeto** no VS Code.

**3. Desenhe o grafo.** Clique com o botão direito em um arquivo no Explorer e escolha **Grafo a partir deste arquivo**.
Para o projeto inteiro, abra a paleta de comandos e rode **Delphos: Indexar o workspace inteiro**.

## Usar o grafo

| Para… | Faça |
|---|---|
| dar zoom e mover | role a tela e arraste o fundo |
| ver os detalhes de um arquivo e abri-lo | clique no nó dele |
| trocar entre árvore e grafo | primeiro select da barra de cima |
| achar um arquivo | busca da barra de cima |
| filtrar por papel, como `#react_component` | painel **Filtros** |
| colorir os arquivos por framework | select de framework, automático por padrão |

## O que ele lê

| | Grafo de arquivos | Árvores de chamada (só no núcleo) |
|---|---|---|
| TypeScript (`.ts`, `.tsx`) | sim | sim |
| Python | sim | ainda não |
| PHP | ainda não | sim |

Ele reconhece o papel dos arquivos em Next.js, React, NestJS e Laravel, inclusive em projetos Laravel hexagonais e
modulares.

Chamadas HTTP e clientes de API também viram nós. Para dar nome aos serviços por trás deles, ponha um
`graph.config.json` na raiz do seu projeto:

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

## Usar só o núcleo

Cada [release](https://github.com/Strovsk/delphos_seeker/releases/latest) traz também o núcleo de cada sistema, como
`delphos-core-linux-x64`. Ele lê um pedido em JSON por linha e responde do mesmo jeito:

```bash
chmod +x delphos-core-linux-x64
echo '{"id":1,"method":"openProject","params":{"projectRoot":"/caminho/do/projeto"}}' | ./delphos-core-linux-x64
```

Métodos: `version`, `openProject`, `filesChanged`, `closeProject`, `detectFramework`, `flows`, `unlinkedCalls` e
`index`.

## Desenvolver

Você precisa de Node.js, Rust e um compilador C.

```bash
npm install
npm run build:core
npm run watch
```

Depois aperte **F5** no VS Code. Uma segunda janela abre com a extensão carregada.

| Para… | Rode |
|---|---|
| testar o núcleo | `cargo test` em `core/` |
| conferir tipos e estilo | `npm run compile` e `npm run lint` |
| gerar o `dist/delphos.vsix` do seu sistema | `npm run package` |

**Publicar uma versão:** ponha a mesma versão nova em `core/Cargo.toml` e `package.json`, rode `cargo check` em `core/` e
`npm install` para atualizar os arquivos de lock, e faça o push na `main`. O CI roda os testes, compila o núcleo para os
quatro sistemas, empacota o `.vsix` e cria a release.

As decisões do projeto estão em [`spec/arch/architecture.md`](./spec/arch/architecture.md).

---

<p align="center"><sub>🐇 The Strovsk's March Hare Was Here</sub></p>
