use std::sync::LazyLock;

use super::{react, Role, Rules};

static ROUTES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)middleware\.(ts|js)$", "middleware"),
        (r"(^|/)app/.*/route\.(ts|js)$", "api-route"),
        (r"(^|/)pages/api/.*\.(ts|js)$", "api-route"),
        (r"(^|/)app/.*/layout\.(tsx|jsx)$", "layout"),
        (r"(^|/)app/.*/page\.(tsx|jsx)$", "page"),
    ])
});
static PAGES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)pages/api/", ""),
        (r"(^|/)pages/(_app|_document)\.(tsx|jsx)$", ""),
        (r"(^|/)pages/.*\.(tsx|jsx)$", "page"),
    ])
});
static ACTIONS: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)actions/.*\.(ts|tsx)$", "server-action"),
        (r"\.action\.(ts|tsx)$", "server-action"),
    ])
});

pub fn classify(path: &str, text: &str) -> Option<Role> {
    ROUTES
        .first_match(path)
        .or_else(|| PAGES.first_match(path).filter(|role| !role.is_empty()))
        .or_else(|| has_directive(text, "use server").then_some("server-action"))
        .or_else(|| ACTIONS.first_match(path))
        .or_else(|| react::classify(path))
}

fn has_directive(text: &str, directive: &str) -> bool {
    let quote = ['"', '\''];
    text.split('\n')
        .map(|line| line.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}'))
        .find(|line| !line.is_empty())
        .is_some_and(|line| {
            let line = line.strip_prefix(quote).unwrap_or(line);
            let unquoted = line.strip_suffix(';').unwrap_or(line).strip_suffix(quote);
            unquoted.unwrap_or(line) == directive
        })
}
