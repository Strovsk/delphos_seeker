export interface Token {
  text: string
  kind: string
  marked: boolean
}

interface Language {
  words: string
  comment: string
  tags?: boolean
  variables?: string
}

const script = 'as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|finally|for|from|function|if|implements|import|in|instanceof|interface|keyof|let|namespace|new|of|private|protected|public|readonly|return|satisfies|static|super|switch|this|throw|try|type|typeof|var|void|while|yield'
const php = 'abstract|and|array|as|bool|break|case|catch|class|clone|const|continue|declare|default|do|echo|else|elseif|enum|extends|final|finally|float|fn|for|foreach|function|if|implements|include|instanceof|int|interface|match|mixed|namespace|new|or|private|protected|public|readonly|require|return|self|static|string|switch|throw|trait|try|use|void|while|yield'
const python = 'and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|self|try|while|with|yield'
const shell = 'case|do|done|elif|else|esac|exit|export|fi|for|function|if|in|local|return|set|then|while'
const sql = 'ADD|ALTER|AND|AS|BY|CREATE|DELETE|DROP|FROM|GROUP|IN|INDEX|INSERT|INTO|IS|JOIN|KEY|LEFT|NOT|ON|OR|ORDER|PRIMARY|SELECT|SET|TABLE|UPDATE|VALUES|WHERE'
const slashComment = '\\/\\/.*|\\/\\*.*?(?:\\*\\/|$)|^\\s*\\*(?:\\s.*|\\/)?$'
const hashComment = '#.*'

const languages: Record<string, Language> = {
  script: { words: script, comment: slashComment, tags: true },
  php: { words: php, comment: `${slashComment}|#(?!\\[).*`, variables: '\\$\\w+' },
  css: { words: 'important|from|to', comment: '\\/\\*.*?(?:\\*\\/|$)|^\\s*\\*.*$', variables: '[@#.][\\w-]+|--[\\w-]+|[\\w-]+(?=\\s*:)' },
  python: { words: python, comment: hashComment },
  shell: { words: shell, comment: '(?:^|\\s)#.*', variables: '\\$\\{?\\w+\\}?' },
  data: { words: 'null|yes|no', comment: '(?:^|\\s)#.*', variables: '"[^"]*"(?=\\s*:)|^\\s*-?\\s*[\\w.\\/-]+(?=\\s*:)' },
  markup: { words: '', comment: '<!--.*?(?:-->|$)', tags: true },
  markdown: { words: '', comment: '<!--.*?(?:-->|$)' },
  sql: { words: `${sql}|${sql.toLowerCase()}`, comment: '--.*' },
  plain: { words: '', comment: '' }
}

const byExtension: Record<string, string> = {
  ts: 'script', tsx: 'script', js: 'script', jsx: 'script', mjs: 'script', cjs: 'script', mts: 'script', vue: 'script', go: 'script', rs: 'script', java: 'script', mdx: 'markdown',
  php: 'php', css: 'css', scss: 'css', less: 'css', py: 'python', sh: 'shell', bash: 'shell', zsh: 'shell',
  json: 'data', yml: 'data', yaml: 'data', toml: 'data', neon: 'data', html: 'markup', xml: 'markup', svg: 'markup', sql: 'sql', md: 'markdown', markdown: 'markdown'
}

const markdownGroups = [
  '(?<comment><!--.*?(?:-->|$))',
  '(?<heading>^\\s{0,3}#{1,6}\\s.*$|^\\s*(?:={3,}|-{3,}|\\*{3,})\\s*$)',
  '(?<comment2>^\\s*>\\s?)',
  '(?<word>^\\s*(?:[-*+]|\\d+[.)])\\s(?:\\[[ xX]\\]\\s)?|^\\s*(?:`{3,}|~{3,}).*$|\\|)',
  '(?<string>`[^`]+`)',
  '(?<strong>\\*\\*[^*]+\\*\\*|__[^_]+__)',
  '(?<emphasis>(?<![*\\w])\\*[^*\\s][^*]*\\*|(?<![_\\w])_[^_\\s][^_]*_(?!\\w))',
  '(?<call>!?\\[[^\\]]*\\])',
  '(?<tag>(?<=\\])\\([^)\\s]*(?:\\s+["\'][^"\']*["\'])?\\)|<https?:[^>]+>|https?:\\/\\/[^\\s)>]+|<\\/?[A-Za-z][^>]*>)'
]

const patterns = new Map<string, RegExp>([['markdown', new RegExp(markdownGroups.join('|'), 'g')]])
const strings = '"(?:[^"\\\\]|\\\\.)*"?|\'(?:[^\'\\\\]|\\\\.)*\'?|`(?:[^`\\\\]|\\\\.)*`?'
const longestLine = 2000

export function languageNamed(name: string): string {
  const short = name.trim().toLowerCase()
  return short in languages ? short : (byExtension[short] ?? 'plain')
}

export function languageOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (name === 'dockerfile' || name === 'makefile') return 'shell'
  const extension = name.slice(name.lastIndexOf('.') + 1)
  return byExtension[extension] ?? 'plain'
}

function patternOf(name: string): RegExp {
  const known = patterns.get(name)
  if (known) return known
  const { words, comment, tags, variables } = languages[name]
  const groups = [
    comment && `(?<comment>${comment})`,
    variables && `(?<variable>${variables})`,
    `(?<string>${strings})`,
    tags && '(?<tag><\\/?[A-Za-z][\\w.:-]*|\\/?>)',
    words && `(?<word>(?<![\\w$])(?:${words})(?![\\w$]))`,
    '(?<value>\\b(?:false|true|null|undefined|NaN|Infinity|\\d[\\d_.]*)\\b)',
    '(?<class>\\b[A-Z]\\w*)',
    '(?<call>\\b\\w+(?=\\())'
  ]
  const pattern = new RegExp(groups.filter(Boolean).join('|'), 'g')
  patterns.set(name, pattern)
  return pattern
}

function plainTokens(text: string, language: string): { text: string; kind: string }[] {
  if (language === 'plain' || text.length > longestLine) return [{ text, kind: '' }]
  const tokens: { text: string; kind: string }[] = []
  let last = 0
  for (const found of text.matchAll(patternOf(language))) {
    if (found[0] === '') continue
    if (found.index > last) tokens.push({ text: text.slice(last, found.index), kind: '' })
    const [kind] = Object.entries(found.groups ?? {}).find(([, value]) => value !== undefined) ?? ['']
    tokens.push({ text: found[0], kind: kind.replace('2', '') })
    last = found.index + found[0].length
  }
  if (last < text.length) tokens.push({ text: text.slice(last), kind: '' })
  return tokens
}

export function highlight(text: string, language: string, mark: [number, number] | null): Token[] {
  const tokens = plainTokens(text, language)
  if (!mark) return tokens.map((token) => ({ ...token, marked: false }))
  let at = 0
  return tokens.flatMap(({ text: value, kind }) => {
    const from = Math.max(0, Math.min(value.length, mark[0] - at))
    const to = Math.max(from, Math.min(value.length, mark[1] - at))
    at += value.length
    const parts = [
      { text: value.slice(0, from), kind, marked: false },
      { text: value.slice(from, to), kind, marked: true },
      { text: value.slice(to), kind, marked: false }
    ]
    return parts.filter((part) => part.text !== '')
  })
}
