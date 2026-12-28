use std::sync::LazyLock;

use super::{Role, Rules};

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    Rules::new(&[
        (r"(^|/)routes/[^/]+\.php$", "route"),
        (r"(^|/)app/Http/Middleware/", "middleware"),
        (r"(^|/)app/Http/Controllers/", "controller"),
        (r"(^|/)app/Http/Requests/", "form-request"),
        (r"(^|/)app/Models/", "model"),
        (r"\.blade\.php$", "view"),
        (r"(^|/)app/Jobs/", "job"),
        (r"(^|/)database/migrations/", "migration"),
        (r"(^|/)database/seeders/", "seeder"),
        (r"(^|/)database/factories/", "factory"),
        (r"(^|/)app/Events/", "event"),
        (r"(^|/)app/Listeners/", "listener"),
        (r"(^|/)app/Providers/", "provider"),
        (r"(^|/)app/Policies/", "policy"),
        (r"(^|/)app/Console/", "command"),
        (r"(^|/)app/(.*/)?Repositor(y|ies)/", "repository"),
        (r"Repository\.php$", "repository"),
        (r"(^|/)app/Services?/", "service"),
        (r"(^|/)app/Actions/", "action"),
        (r"(^|/)app/Http/Resources?/", "resource"),
        (r"(^|/)app/(Notifications|Mail)/", "notification"),
        (r"(^|/)app/Exceptions?/", "exception"),
        (r"(^|/)app/Enums?/", "enum"),
        (r"(?i)(^|/)app/DTOs?/", "dto"),
        (r"(^|/)app/ValueObjects?/", "value-object"),
        (r"(^|/)app/Casts/", "cast"),
        (r"(^|/)app/(Contracts|Interfaces)/", "contract"),
        (r"(^|/)app/(Traits|Concerns)/", "trait"),
        (r"(^|/)app/((Http/)?Helpers?|Support|Utils?)/", "util"),
        (r"(^|/)(config|bootstrap)/", "config"),
        (r"(^|/)lang/", "translation"),
    ])
});

pub fn classify(path: &str) -> Option<Role> {
    if !path.ends_with(".php") {
        return None;
    }
    RULES.first_match(path)
}
