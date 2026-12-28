use std::sync::LazyLock;

use super::{laravel, Role, Rules};

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)Modules/[^/]+/(.*/)?Routes/", "route"),
        (r"(^|/)Modules/[^/]+/(.*/)?Controllers/", "controller"),
        (r"(^|/)Modules/[^/]+/(.*/)?Middlewares?/", "middleware"),
        (r"(^|/)Modules/[^/]+/(.*/)?Requests/", "form-request"),
        (r"(^|/)Modules/[^/]+/(.*/)?Resources/", "resource"),
        (r"(^|/)Modules/[^/]+/(.*/)?Models/", "model"),
        (r"(^|/)Modules/[^/]+/(.*/)?Commands?/", "command"),
        (r"(^|/)Modules/[^/]+/(.*/)?Messages/", "notification"),
        (r"(^|/)Modules/[^/]+/(.*/)?Filters/", "filter"),
        (r"(^|/)Modules/[^/]+/(.*/)?Services/", "service"),
        (r"(^|/)Modules/[^/]+/(.*/)?Mappers/", "mapper"),
        (r"(^|/)Modules/[^/]+/(.*/)?Enums?/", "enum"),
        (r"(^|/)Modules/[^/]+/(.*/)?Exceptions?/", "exception"),
        (r"(^|/)Modules/[^/]+/(.*/)?Utils?/", "util"),
        (r"(?i)(^|/)Modules/[^/]+/Database/migrations/", "migration"),
        (r"(?i)(^|/)Modules/[^/]+/Database/seeders/", "seeder"),
        (r"(?i)(^|/)Modules/[^/]+/Database/factories/", "factory"),
        (r"(^|/)Modules/[^/]+/[^/]+ServiceProvider\.php$", "provider"),
        (r"(^|/)app/Shared/(.*/)?Gateways?/", "gateway"),
        (r"(^|/)app/Shared/(.*/)?Adapters?/", "adapter"),
    ])
});

pub fn classify(path: &str) -> Option<Role> {
    if !path.ends_with(".php") {
        return None;
    }
    RULES.first_match(path).or_else(|| laravel::classify(path))
}
