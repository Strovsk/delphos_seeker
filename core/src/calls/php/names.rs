use std::collections::HashMap;

use super::TypeDecl;

const EXTERNAL_TYPES: [&str; 23] = [
    "int",
    "integer",
    "float",
    "double",
    "string",
    "bool",
    "boolean",
    "array",
    "iterable",
    "void",
    "never",
    "null",
    "false",
    "true",
    "callable",
    "scalar",
    "resource",
    "list",
    "numeric",
    "class-string",
    "array-key",
    "positive-int",
    "non-empty-string",
];
const LISTS: [&str; 12] = [
    "array",
    "list",
    "iterable",
    "non-empty-array",
    "non-empty-list",
    "Collection",
    "LengthAwarePaginator",
    "Paginator",
    "LazyCollection",
    "Generator",
    "Traversable",
    "Iterator",
];

#[derive(Default)]
pub struct Names {
    pub namespace: String,
    pub classes: HashMap<String, String>,
    pub functions: HashMap<String, String>,
}

pub fn last_segment(name: &str) -> &str {
    name.rsplit('\\').next().unwrap_or(name)
}

impl Names {
    pub fn class(&self, name: &str) -> String {
        if let Some(absolute) = name.strip_prefix('\\') {
            return absolute.to_string();
        }
        let (first, rest) = name
            .split_once('\\')
            .map_or((name, None), |(first, rest)| (first, Some(rest)));
        if first == "namespace" {
            return self.in_namespace(rest.unwrap_or_default());
        }
        match (self.classes.get(first), rest) {
            (Some(imported), Some(rest)) => format!("{imported}\\{rest}"),
            (Some(imported), None) => imported.clone(),
            (None, _) => self.in_namespace(name),
        }
    }

    pub fn function(&self, name: &str) -> String {
        match self.functions.get(name) {
            Some(imported) => imported.clone(),
            None if name.contains('\\') => self.class(name),
            None => self.in_namespace(name),
        }
    }

    pub fn in_namespace(&self, name: &str) -> String {
        if self.namespace.is_empty() {
            name.to_string()
        } else {
            format!("{}\\{name}", self.namespace)
        }
    }

    pub fn declared(&self, text: &str) -> TypeDecl {
        let text = text.trim().trim_start_matches('?').trim();
        let parts = split_top_level(text, &['|', '&']);
        if parts.len() > 1 {
            let types: Vec<_> = parts
                .into_iter()
                .filter(|part| !part.trim().eq_ignore_ascii_case("null"))
                .map(|part| self.declared(part))
                .collect();
            return match types.len() {
                1 => types.into_iter().next().unwrap_or(TypeDecl::Unknown),
                _ => TypeDecl::Union(types),
            };
        }
        let text = text.trim_start_matches('(').trim_end_matches(')').trim();
        if let Some(item) = text.strip_suffix("[]") {
            return TypeDecl::List(Box::new(self.declared(item)));
        }
        if let Some((outer, arguments)) = text.strip_suffix('>').and_then(|text| text.split_once('<')) {
            if LISTS.contains(&last_segment(outer)) {
                let item = split_top_level(arguments, &[',']).pop().unwrap_or_default().to_string();
                return TypeDecl::List(Box::new(self.declared(&item)));
            }
            return self.declared(outer);
        }
        match text {
            "" | "mixed" | "object" => TypeDecl::Unknown,
            "self" | "static" | "$this" => TypeDecl::SelfType,
            _ if text.contains('{') || EXTERNAL_TYPES.contains(&text) => TypeDecl::External,
            _ if text
                .chars()
                .all(|character| character.is_alphanumeric() || character == '\\' || character == '_') =>
            {
                TypeDecl::Class(self.class(text))
            }
            _ => TypeDecl::Unknown,
        }
    }

    pub fn documented(&self, comment: &str, tag: &str, variable: Option<&str>) -> Option<TypeDecl> {
        comment.lines().find_map(|line| {
            let line = line.trim().trim_start_matches(['/', '*', ' ']).trim_end_matches("*/");
            let rest = line.strip_prefix(tag)?.strip_prefix([' ', '\t'])?.trim();
            let end = type_end(rest);
            let (text, after) = rest.split_at(end);
            let named = after.split_whitespace().next().unwrap_or_default();
            let named = named.trim_start_matches(['.', '&']).strip_prefix('$');
            match (variable, named) {
                (Some(variable), Some(named)) if variable != named => None,
                (Some(_), None) if tag == "@param" => None,
                _ => Some(self.declared(text)).filter(|declared| *declared != TypeDecl::Unknown),
            }
        })
    }
}

fn type_end(text: &str) -> usize {
    let mut depth = 0;
    for (index, character) in text.char_indices() {
        match character {
            '<' | '{' | '(' => depth += 1,
            '>' | '}' | ')' => depth -= 1,
            character if character.is_whitespace() && depth <= 0 => return index,
            _ => {}
        }
    }
    text.len()
}

fn split_top_level<'a>(text: &'a str, separators: &[char]) -> Vec<&'a str> {
    let mut parts = Vec::new();
    let (mut depth, mut start) = (0, 0);
    for (index, character) in text.char_indices() {
        match character {
            '<' | '{' | '(' => depth += 1,
            '>' | '}' | ')' => depth -= 1,
            character if depth == 0 && separators.contains(&character) => {
                parts.push(&text[start..index]);
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    parts.push(&text[start..]);
    parts
}

pub fn prefer_documented(declared: TypeDecl, documented: Option<TypeDecl>) -> TypeDecl {
    let is_vague = match &declared {
        TypeDecl::Unknown | TypeDecl::External => true,
        TypeDecl::Class(name) => LISTS.contains(&last_segment(name)),
        _ => false,
    };
    match documented {
        Some(documented) if is_vague => documented,
        _ => declared,
    }
}
