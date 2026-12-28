use std::sync::LazyLock;

use super::{Role, Rules};

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)use[A-Z0-9][^/]*$", "hook"),
        (r"(^|/)(actions|services)/", "action"),
        (r"\.(action|service)\.(ts|tsx|js|jsx)$", "action"),
        (r"(^|/)(routes|pages)/", "route"),
        (r"\.(page|route)\.(tsx|jsx)$", "route"),
        (r"(^|/)context/", "context"),
        (r"(Context|Provider)\.(tsx|ts)$", "context"),
        (r"(^|/)store/", "store"),
        (r"\.(slice|store|reducer)\.(ts|tsx|js|jsx)$", "store"),
        (r"(?i)\.(tsx|jsx)$", "component"),
        (r"\.hook\.(ts|js)$", "hook"),
        (r"\.context\.(ts|js)$", "context"),
        (r"\.d\.ts$", "type"),
        (r"\.(interface|interfaces|type|types)\.ts$", "type"),
        (r"\.styles?\.(ts|js)$", "style"),
        (r"\.(const|consts|constant|constants)\.(ts|js)$", "constant"),
        (r"\.(mock|mocks|fixture|fixtures)\.(ts|js)$", "mock"),
        (r"\.(util|utils|helper|helpers)\.(ts|js)$", "util"),
        (r"\.config\.(ts|js)$", "config"),
        (r"(^|/)index\.(ts|js)$", "index"),
        (r"(^|/)(types|interfaces)/", "type"),
        (r"(?i)(^|/)(theme|styles)/", "style"),
        (r"(^|/)(constants|consts)/", "constant"),
        (r"(^|/)(mocks?|__mocks__|fixtures)/", "mock"),
        (r"(^|/)(configs?|\.storybook)/", "config"),
        (r"(^|/)(utils?|helpers?|libs?)/", "util"),
    ])
});

pub fn classify(path: &str) -> Option<Role> {
    let (_, extension) = path.rsplit_once('.')?;
    if !["ts", "tsx", "js", "jsx"].contains(&extension.to_lowercase().as_str()) {
        return None;
    }
    RULES.first_match(path)
}
