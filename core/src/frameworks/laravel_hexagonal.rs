use std::sync::LazyLock;

use super::{laravel, Role, Rules};

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)app/Core/(.*/)?Ports?/UseCases?/", "use-case"),
        (r"(^|/)app/Core/(.*/)?Ports?/", "port"),
        (r"(^|/)app/Core/(.*/)?Exceptions?/", "exception"),
        (r"(^|/)app/Core/(.*/)?Events?/", "event"),
        (r"(^|/)app/Core/(.*/)?(ValueObjects?|VO)/", "value-object"),
        (r"(^|/)app/Core/(.*/)?(Entity|Entities)/", "entity"),
        (r"(^|/)app/Core/(.*/)?Enums?/", "enum"),
        (r"(^|/)app/Core/(.*/)?Services?/", "service"),
        (r"(^|/)app/Core/(.*/)?(Bus|Command)/", "bus"),
        (r"(^|/)app/Core/(.*/)?Traits?/", "trait"),
        (r"(^|/)app/Core/(.*/)?(Support|Helpers?|Utils?)/", "util"),
        (r"(^|/)app/Adapters?/Presenters?/", "presenter"),
        (r"(^|/)app/Adapters?/ViewModels?/", "presenter"),
        (r"(^|/)app/Infra(structure)?/(.*/)?Mappers?/", "mapper"),
        (r"(^|/)app/Infra(structure)?/(.*/)?Models/", "model"),
        (
            r"(^|/)app/Infra(structure)?/(.*/)?(Repository|Repositories)/",
            "repository",
        ),
        (r"(^|/)app/Infra(structure)?/(.*/)?Quer(y|ies)/", "query"),
        (r"(^|/)app/Infra(structure)?/(.*/)?Gateways?/", "gateway"),
        (r"(^|/)app/(Infra(structure)?|Adapters?)/", "adapter"),
    ])
});

pub fn classify(path: &str) -> Option<Role> {
    if !path.ends_with(".php") {
        return None;
    }
    RULES.first_match(path).or_else(|| laravel::classify(path))
}
