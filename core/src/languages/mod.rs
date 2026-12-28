mod python;
mod typescript;

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use streaming_iterator::StreamingIterator;
use tree_sitter::{Parser, Query, QueryCursor};

use crate::calls::php;
use crate::calls::{self, Module};
use crate::source::{CodeRange, Source};
use typescript::Aliases;

pub struct Import {
    pub specifier: String,
    pub range: CodeRange,
}

pub struct Gateway {
    pub target: String,
    pub range: CodeRange,
}

#[derive(Default)]
pub struct Extracted {
    pub imports: Vec<Import>,
    pub gateways: Vec<Gateway>,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Language {
    TypeScript,
    Tsx,
    Python,
    Php,
}

struct Reader {
    parser: Parser,
    query: Query,
}

thread_local! {
    static READERS: RefCell<HashMap<Language, Reader>> = RefCell::new(HashMap::new());
    static MODULE_PARSERS: RefCell<HashMap<Language, Parser>> = RefCell::new(HashMap::new());
}

impl Language {
    pub fn of(file: &Path) -> Option<Self> {
        match file.extension()?.to_str()? {
            "ts" => Some(Self::TypeScript),
            "tsx" => Some(Self::Tsx),
            "py" => Some(Self::Python),
            "php" => Some(Self::Php),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::TypeScript | Self::Tsx => "typescript",
            Self::Python => "python",
            Self::Php => "php",
        }
    }

    pub fn has_calls(self) -> bool {
        matches!(self, Self::TypeScript | Self::Tsx | Self::Php)
    }

    pub fn extract(self, source: &Source) -> Extracted {
        let Some((grammar, query)) = self.grammar() else {
            return Extracted::default();
        };
        READERS.with_borrow_mut(|readers| {
            let reader = readers.entry(self).or_insert_with(|| {
                let mut parser = Parser::new();
                parser.set_language(&grammar).expect("compatible grammar");
                Reader {
                    parser,
                    query: Query::new(&grammar, query).expect("valid query"),
                }
            });
            reader.extract(source)
        })
    }

    fn grammar(self) -> Option<(tree_sitter::Language, &'static str)> {
        match self {
            Self::TypeScript => Some((tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(), typescript::QUERY)),
            Self::Tsx => Some((tree_sitter_typescript::LANGUAGE_TSX.into(), typescript::QUERY)),
            Self::Python => Some((tree_sitter_python::LANGUAGE.into(), python::QUERY)),
            Self::Php => None,
        }
    }
}

impl Reader {
    fn extract(&mut self, source: &Source) -> Extracted {
        let mut extracted = Extracted::default();
        let Some(tree) = self.parser.parse(&source.text, None) else {
            return extracted;
        };
        let names = self.query.capture_names();
        let mut cursor = QueryCursor::new();
        let mut captures = cursor.captures(&self.query, tree.root_node(), source.text.as_bytes());
        while let Some((found, index)) = captures.next() {
            let capture = found.captures[*index];
            let bytes = capture.node.byte_range();
            let text = strip_quotes(&source.text[bytes.clone()]).to_string();
            let range = source.range(bytes.start, bytes.end);
            match names[capture.index as usize] {
                "import.specifier" => extracted.imports.push(Import { specifier: text, range }),
                "gateway.target" => extracted.gateways.push(Gateway { target: text, range }),
                _ => {}
            }
        }
        extracted
    }
}

fn strip_quotes(text: &str) -> &str {
    ['"', '\'', '`']
        .iter()
        .find_map(|quote| text.strip_prefix(*quote)?.strip_suffix(*quote))
        .unwrap_or(text)
}

pub fn read_module(language: Language, text: &str) -> Option<Module> {
    let (grammar, _) = language.grammar()?;
    if !language.has_calls() {
        return None;
    }
    MODULE_PARSERS.with_borrow_mut(|parsers| {
        let parser = parsers.entry(language).or_insert_with(|| {
            let mut parser = Parser::new();
            parser.set_language(&grammar).expect("compatible grammar");
            parser
        });
        Some(calls::extract(&parser.parse(text, None)?, text))
    })
}

pub fn read_php(text: &str) -> Option<php::Extracted> {
    MODULE_PARSERS.with_borrow_mut(|parsers| {
        let parser = parsers.entry(Language::Php).or_insert_with(|| {
            let mut parser = Parser::new();
            parser
                .set_language(&tree_sitter_php::LANGUAGE_PHP.into())
                .expect("compatible grammar");
            parser
        });
        Some(php::extract(&parser.parse(text, None)?, text))
    })
}

pub struct Resolver {
    root: PathBuf,
    aliases: Aliases,
}

impl Resolver {
    pub fn new(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            aliases: Aliases::load(root),
        }
    }

    pub fn belongs_to_project(&self, specifier: &str) -> bool {
        specifier.starts_with('.') || self.aliases.matches(specifier)
    }

    pub fn resolve(&self, language: Language, specifier: &str, from: &Path) -> Option<PathBuf> {
        match language {
            Language::TypeScript | Language::Tsx => typescript::resolve(specifier, from, &self.aliases),
            Language::Python => python::resolve(specifier, from, &self.root),
            Language::Php => None,
        }
    }
}
