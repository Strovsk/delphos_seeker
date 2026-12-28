use std::sync::LazyLock;

use super::{Role, Rules};

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"\.controller\.ts$", "controller"),
        (r"\.module\.ts$", "module"),
        (r"\.guard\.ts$", "guard"),
        (r"\.interceptor\.ts$", "interceptor"),
        (r"\.middleware\.ts$", "middleware"),
        (r"\.decorator\.ts$", "decorator"),
        (r"\.pipe\.ts$", "pipe"),
        (r"\.filter\.ts$", "exception-filter"),
        (r"(^|/)controllers?/", "controller"),
        (r"(^|/)modules/", "module"),
        (r"(^|/)guards?/", "guard"),
        (r"(^|/)interceptors?/", "interceptor"),
        (r"(^|/)middlewares?/", "middleware"),
        (r"(^|/)decorators?/", "decorator"),
        (r"(^|/)requests?/", "request"),
        (r"(^|/)responses?/", "response"),
        (r"(^|/)ports?/use-cases?/", "use-case"),
        (r"(^|/)ports?/", "port"),
        (r"(^|/)exceptions?/", "exception"),
        (r"(^|/)exception-handlers/", "exception-filter"),
        (r"(^|/)event-handlers/", "listener"),
        (r"(^|/)application/use-cases?/", "use-case"),
        (r"(^|/)application/quer(y|ies)/", "query"),
        (r"(^|/)saga/", "saga"),
        (r"(^|/)events?/", "event"),
        (r"(^|/)entit(y|ies)/", "entity"),
        (r"(^|/)(vo|value-objects?)/", "value-object"),
        (r"(^|/)enums?/", "enum"),
        (r"(^|/)jobs?/", "job"),
        (r"(^|/)commands?/", "command"),
        (r"(^|/)mappers?/", "mapper"),
        (r"(^|/)(repository|repositories)/", "repository"),
        (r"(^|/)dao/", "query"),
        (r"(^|/)gateways?/", "gateway"),
        (r"(^|/)services?/", "service"),
        (r"(^|/)adapters?/", "adapter"),
        (r"(^|/)(types|interfaces)/", "type"),
        (r"(^|/)utils?/", "util"),
        (r"(^|/)config/", "config"),
        (r"(^|/)prisma/seeds?/", "seeder"),
    ])
});

pub fn classify(path: &str) -> Option<Role> {
    if !path.ends_with(".ts") {
        return None;
    }
    RULES.first_match(path)
}
