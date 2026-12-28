mod detect;
mod laravel;
mod laravel_hexagonal;
mod laravel_modular;
mod nestjs;
mod nextjs;
mod react;

use regex::RegexSet;
use serde::Serialize;

pub use detect::detect_framework;

pub type Role = &'static str;

#[derive(Serialize)]
pub struct Roles {
    #[serde(skip_serializing_if = "Option::is_none")]
    react: Option<Role>,
    #[serde(skip_serializing_if = "Option::is_none")]
    nextjs: Option<Role>,
    #[serde(skip_serializing_if = "Option::is_none")]
    laravel: Option<Role>,
    #[serde(rename = "laravel-hexagonal", skip_serializing_if = "Option::is_none")]
    laravel_hexagonal: Option<Role>,
    #[serde(rename = "laravel-modular", skip_serializing_if = "Option::is_none")]
    laravel_modular: Option<Role>,
    #[serde(skip_serializing_if = "Option::is_none")]
    nestjs: Option<Role>,
}

impl Roles {
    pub fn is_empty(&self) -> bool {
        [
            self.react,
            self.nextjs,
            self.laravel,
            self.laravel_hexagonal,
            self.laravel_modular,
            self.nestjs,
        ]
        .iter()
        .all(Option::is_none)
    }
}

pub fn classify(path: &str, text: &str) -> Roles {
    Roles {
        react: react::classify(path),
        nextjs: nextjs::classify(path, text),
        laravel: laravel::classify(path),
        laravel_hexagonal: laravel_hexagonal::classify(path),
        laravel_modular: laravel_modular::classify(path),
        nestjs: nestjs::classify(path),
    }
}

struct Rules {
    patterns: RegexSet,
    roles: Vec<Role>,
}

impl Rules {
    fn new(rules: &[(&str, Role)]) -> Self {
        Self {
            patterns: RegexSet::new(rules.iter().map(|(pattern, _)| pattern)).expect("valid rules"),
            roles: rules.iter().map(|(_, role)| *role).collect(),
        }
    }

    fn first_match(&self, path: &str) -> Option<Role> {
        self.patterns.matches(path).iter().next().map(|index| self.roles[index])
    }
}
