use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};

use super::Project;

struct Fixture(PathBuf);

impl Fixture {
    fn new(name: &str, files: &[(&str, &str)]) -> Self {
        let root = std::env::temp_dir().join(format!("delphos-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for (path, text) in files {
            let path = root.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        Self(root)
    }

    fn links(&self) -> BTreeSet<String> {
        let project = Project::open(&self.0, &|_| {});
        let name = |id: usize| {
            let function = &project.graph.functions[id];
            format!("{}#{}", project.files[function.file].relative_path, function.name)
        };
        let calls = project.graph.calls.iter();
        calls
            .map(|call| format!("{} {:?} {}", name(call.from), call.kind, name(call.to)))
            .collect()
    }

    fn flows(&self, file: &str) -> Value {
        json!(Project::open(&self.0, &|_| {}).flows(&self.0.join(file), None).unwrap())
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn set(items: &[&str]) -> BTreeSet<String> {
    items.iter().map(|item| item.to_string()).collect()
}

#[test]
fn follows_aliases_barrels_and_wrapped_components() {
    let fixture = Fixture::new(
        "barrels",
        &[
            ("tsconfig.json", r#"{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}"#),
            ("src/ui/index.ts", "export * from './Card';\nexport { default as Table } from './Table';"),
            ("src/ui/Card.tsx", "import { memo } from 'react';\nexport const Card = memo(() => <div />);"),
            ("src/ui/Table.tsx", "function Table() { return <table /> }\nexport default Table;"),
            (
                "src/Page.tsx",
                "import { Card, Table as Grid } from '@/ui';\nimport * as ui from '@/ui';\nexport const Page = () => <><Card /><Grid /><ui.Card /></>;",
            ),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "src/Page.tsx#Page Render src/ui/Card.tsx#Card",
            "src/Page.tsx#Page Render src/ui/Table.tsx#Table"
        ])
    );
}

#[test]
fn ignores_types_and_shadowed_names() {
    let fixture = Fixture::new(
        "shadow",
        &[
            ("a.ts", "export const load = () => 1;\nexport interface Shape { a: number }"),
            (
                "b.ts",
                "import { load, type Shape } from './a';\nexport const one = (load: () => Shape) => load();\nexport const two = () => { const load = () => 2; return load(); };\nexport const three = (x: typeof load) => x;",
            ),
        ],
    );
    assert_eq!(fixture.links(), set(&[]));
}

#[test]
fn follows_functions_passed_as_values_and_objects_that_hold_them() {
    let fixture = Fixture::new(
        "values",
        &[
            ("api.ts", "export const getUser = async () => fetch('/u');\nexport const LIMIT = 10;"),
            (
                "hook.ts",
                "import { useQuery } from 'q';\nimport { getUser, LIMIT } from './api';\nexport const useUser = () => useQuery({ queryFn: getUser, limit: LIMIT });",
            ),
            ("tabs.ts", "import { useUser } from './hook';\nexport const tabs = [{ use: useUser }];"),
            ("list.ts", "import { tabs } from './tabs';\nexport const list = () => tabs.map(tab => tab.use());"),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "hook.ts#useUser Reference api.ts#getUser",
            "list.ts#list Reference tabs.ts#tabs",
            "tabs.ts#tabs Reference hook.ts#useUser",
        ])
    );
}

#[test]
fn links_methods_of_classes_and_objects() {
    let fixture = Fixture::new(
        "methods",
        &[
            (
                "client.ts",
                "export class Client { get() { return this.send(); }\n send() { return 1; } }\nexport const api = { list() { return new Client().get(); }, make: () => { const c = new Client(); return c.get(); } };",
            ),
            ("use.ts", "import { api } from './client';\nexport function run() { return api.make(); }"),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "client.ts#Client Contains client.ts#Client.get",
            "client.ts#Client.get Call client.ts#Client.send",
            "client.ts#api Contains client.ts#api.list",
            "client.ts#api Contains client.ts#api.make",
            "client.ts#api.list New client.ts#Client",
            "client.ts#api.make Call client.ts#Client.get",
            "client.ts#api.make New client.ts#Client",
            "use.ts#run Call client.ts#api.make",
        ])
    );
}

#[test]
fn follows_dynamic_imports() {
    let fixture = Fixture::new(
        "dynamic",
        &[
            ("Map.tsx", "export default function Map() { return <div /> }\nexport const Pin = () => <i />;"),
            (
                "View.tsx",
                "import dynamic from 'next/dynamic';\nconst Lazy = dynamic(() => import('./Map'));\nconst Pin = dynamic(() => import('./Map').then(m => m.Pin));\nexport const View = () => <Lazy><Pin /></Lazy>;",
            ),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "View.tsx#Lazy Reference Map.tsx#Map",
            "View.tsx#Pin Reference Map.tsx#Pin",
            "View.tsx#View Render View.tsx#Lazy",
            "View.tsx#View Render View.tsx#Pin",
        ])
    );
}

#[test]
fn separates_flows_by_page_and_function() {
    let fixture = Fixture::new(
        "flows",
        &[
            ("package.json", r#"{"dependencies":{"next":"1"}}"#),
            ("src/app/[lang]/(private)/a/page.tsx", "import { one } from '../../../../shared';\nexport default function A() { return one(); }"),
            ("src/app/[lang]/b/page.tsx", "import { two } from '../../../shared';\nexport default function B() { return two(); }"),
            ("src/app/api/x/route.ts", "import { one } from '../../../shared';\nexport async function GET() { return one(); }"),
            ("src/shared.ts", "import { deep } from './deep';\nexport const one = () => deep();\nexport const two = () => 2;\nexport const lost = () => 3;"),
            ("src/deep.ts", "export const deep = () => 1;"),
        ],
    );
    let result = fixture.flows("src/shared.ts");
    let summary: Vec<_> = result["flows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|flow| {
            let name = |id: &Value| {
                result["functions"][id.as_u64().unwrap() as usize]["name"]
                    .as_str()
                    .unwrap()
            };
            let calls = flow["calls"].as_array().unwrap().iter().map(|call| {
                let call = &result["calls"][call.as_u64().unwrap() as usize];
                format!("{}>{}", name(&call["from"]), name(&call["to"]))
            });
            format!(
                "{} {} {}",
                flow["kind"].as_str().unwrap(),
                flow["label"].as_str().unwrap(),
                calls.collect::<Vec<_>>().join(",")
            )
        })
        .collect();
    assert_eq!(
        summary,
        [
            "page /[lang]/a A>one,one>deep",
            "page /[lang]/b B>two",
            "route GET /api/x GET>one,one>deep",
            "unknown lost "
        ]
    );
}

#[test]
fn finds_react_router_routes() {
    let fixture = Fixture::new(
        "routes",
        &[
            ("package.json", r#"{"dependencies":{"react":"1"}}"#),
            ("Home.tsx", "export const Home = () => <div />;"),
            (
                "routes.tsx",
                "import { Route, Routes } from 'react-router-dom';\nimport { Home } from './Home';\nexport const App = () => <Routes><Route path=\"/home\" element={<Home />} /></Routes>;",
            ),
        ],
    );
    let flows = fixture.flows("Home.tsx");
    assert_eq!(flows["flows"][0]["kind"], "route");
    assert_eq!(flows["flows"][0]["label"], "/home");
}

#[test]
fn follows_compound_components_and_drops_methods_of_plain_data() {
    let fixture = Fixture::new(
        "compound",
        &[
            ("Root.tsx", "export const CardRoot = () => <div />;\nexport const CardTitle = () => <b />;"),
            (
                "card.ts",
                "import { CardRoot, CardTitle } from './Root';\nexport const Card = { Root: CardRoot, CardTitle };\nexport const IDS = ['a'];",
            ),
            (
                "Page.tsx",
                "import { Card, IDS } from './card';\nexport const Page = () => <Card.Root><Card.CardTitle />{IDS.includes('a')}</Card.Root>;",
            ),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "Page.tsx#Page Render Root.tsx#CardRoot",
            "Page.tsx#Page Render Root.tsx#CardTitle",
            "card.ts#Card Reference Root.tsx#CardRoot",
            "card.ts#Card Reference Root.tsx#CardTitle",
        ])
    );
}

#[test]
fn reads_aliases_from_referenced_configs() {
    let fixture = Fixture::new(
        "references",
        &[
            (
                "tsconfig.json",
                r#"{"files":[],"references":[{"path":"./tsconfig.web.json"}]}"#,
            ),
            ("tsconfig.web.json", r#"{"extends":"./tsconfig.base"}"#),
            (
                "tsconfig.base.json",
                r#"{"compilerOptions":{"paths":{"@shared/*":["src/shared/*"]}}}"#,
            ),
            ("src/shared/types.ts", "export function names() { return []; }"),
            (
                "src/main.ts",
                "import { names } from '@shared/types';\nexport const run = () => names();",
            ),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&["src/main.ts#run Call src/shared/types.ts#names"])
    );
}

#[test]
fn updates_changed_new_and_removed_files() {
    let fixture = Fixture::new(
        "update",
        &[
            ("package.json", r#"{"dependencies":{"next":"1"}}"#),
            (
                "src/app/a/page.tsx",
                "import { load } from '../../load';\nexport default function A() { return load(); }",
            ),
            ("src/other.ts", "export const other = () => 1;"),
        ],
    );
    let path = |file: &str| fixture.0.join(file);
    let mut project = Project::open(&fixture.0, &|_| {});
    assert_eq!(project.unlinked(None).len(), 1);

    fs::write(path("src/load.ts"), "export const load = () => 1;").unwrap();
    project.update(&[path("src/load.ts")], &|_| {});
    assert_eq!(project.unlinked(None).len(), 0);
    assert_eq!(project.graph.calls.len(), 1);

    fs::write(
        path("src/load.ts"),
        "import { other } from './other';\nexport const load = () => other();",
    )
    .unwrap();
    project.update(&[path("src/load.ts")], &|_| {});
    assert_eq!(project.graph.calls.len(), 2);

    fs::remove_file(path("src/other.ts")).unwrap();
    project.update(&[path("src/other.ts")], &|_| {});
    assert_eq!(project.graph.calls.len(), 1);
    assert_eq!(project.unlinked(Some(&path("src/load.ts"))).len(), 1);
    assert!(project.flows(&path("src/other.ts"), None).is_err());
}

#[test]
fn lists_unlinked_calls_of_a_file_with_the_reason() {
    let fixture = Fixture::new(
        "unlinked",
        &[
            (
                "src/a.ts",
                "import { gone } from './gone';\nexport function run(onDone: () => void, items: string[]) {\n  \
                 const inner = () => gone();\n  inner();\n  onDone();\n  items.map(String);\n}",
            ),
            ("app/Order.php", "<?php class Order {}"),
            ("tool.py", "import os"),
        ],
    );
    let flows = fixture.flows("src/a.ts");
    let unlinked: Vec<_> = flows["unlinked"].as_array().unwrap().iter().collect();
    let found: Vec<_> = unlinked
        .iter()
        .map(|call| {
            format!(
                "{} {} {} {}",
                call["line"], call["function"], call["name"], call["reason"]
            )
            .replace('"', "")
        })
        .collect();
    assert_eq!(
        found,
        ["2 run gone missing", "4 run onDone variable", "5 run map member"]
    );
    let summary = json!(Project::open(&fixture.0, &|_| {}).summary());
    assert_eq!(summary["callLanguages"], json!(["php", "typescript"]));
    assert_eq!(summary["unreadLanguages"], json!(["python"]));
}

#[test]
fn follows_laravel_routes_bindings_events_and_commands() {
    let fixture = Fixture::new(
        "laravel",
        &[
            ("composer.json", r#"{"require":{"laravel/framework":"^11"}}"#),
            (
                "app/Providers/RouteServiceProvider.php",
                "<?php\nnamespace App\\Providers;\nclass RouteServiceProvider { function boot() {\n\
                 $this->routes(function () { Route::prefix('api')->group(base_path('routes/api.php')); });\n} }",
            ),
            (
                "app/Providers/AppServiceProvider.php",
                "<?php\nnamespace App\\Providers;\nuse App\\{SaveOrder, SaveOrderService, Orders, SqlOrders, FileOrders};\n\
                 class AppServiceProvider { function register() {\n\
                 $this->app->bind(SaveOrder::class, SaveOrderService::class);\n\
                 $this->app->when(SaveOrderService::class)->needs(Orders::class)->give(fn ($app) => \
                 $app->make(SqlOrders::class));\n} \
                 protected $listen = [\\App\\OrderSaved::class => [\\App\\SendMail::class]]; }",
            ),
            (
                "routes/api.php",
                "<?php\nuse App\\OrderController;\nRoute::group(['prefix' => 'v1'], function () {\n\
                 Route::post('/orders', OrderController::class)->middleware('auth');\n\
                 Route::get('/orders/{id}', [OrderController::class, 'show']);\n});",
            ),
            (
                "app/OrderController.php",
                "<?php\nnamespace App;\nclass OrderController {\n\
                 function __construct(private SaveOrder $useCase) {}\n\
                 function __invoke() { return $this->useCase->execute(); }\n\
                 function show() {}\n}",
            ),
            (
                "app/SaveOrder.php",
                "<?php\nnamespace App;\ninterface SaveOrder { function execute(); }",
            ),
            (
                "app/Orders.php",
                "<?php\nnamespace App;\ninterface Orders { function save(): Order; }",
            ),
            (
                "app/SqlOrders.php",
                "<?php\nnamespace App;\nclass SqlOrders implements Orders { function save(): Order {} }",
            ),
            (
                "app/FileOrders.php",
                "<?php\nnamespace App;\nclass FileOrders implements Orders { function save(): Order {} }",
            ),
            (
                "app/Order.php",
                "<?php\nnamespace App;\nclass Order { function total() {} }",
            ),
            (
                "app/SaveOrderService.php",
                "<?php\nnamespace App;\nclass SaveOrderService implements SaveOrder {\n\
                 function __construct(private Orders $orders) {}\n\
                 function execute() { $order = $this->orders->save(); $order->total(); event(new OrderSaved()); }\n}",
            ),
            ("app/OrderSaved.php", "<?php\nnamespace App;\nclass OrderSaved {}"),
            (
                "app/SendMail.php",
                "<?php\nnamespace App;\nclass SendMail { function handle(OrderSaved $event) {} }",
            ),
            (
                "app/Console/SyncOrders.php",
                "<?php\nnamespace App\\Console;\nclass SyncOrders extends \\Illuminate\\Console\\Command {\n\
                 protected $signature = 'orders:sync {--all}';\n\
                 function handle(\\App\\SaveOrder $save) { $save->execute(); }\n}",
            ),
        ],
    );
    assert_eq!(
        fixture.links(),
        set(&[
            "app/Console/SyncOrders.php#SyncOrders::handle Call app/SaveOrderService.php#SaveOrderService::execute",
            "app/OrderController.php#OrderController::__invoke Call \
             app/SaveOrderService.php#SaveOrderService::execute",
            "app/SaveOrderService.php#SaveOrderService::execute Call app/Order.php#Order::total",
            "app/SaveOrderService.php#SaveOrderService::execute Call app/SqlOrders.php#SqlOrders::save",
            "app/SaveOrderService.php#SaveOrderService::execute Dispatch app/SendMail.php#SendMail::handle",
            "app/SaveOrderService.php#SaveOrderService::execute New app/OrderSaved.php#OrderSaved",
        ])
    );
    let labels = |file: &str| -> Vec<String> {
        let flows = fixture.flows(file);
        let flows = flows["flows"].as_array().unwrap().iter();
        flows
            .map(|flow| format!("{} {}", flow["kind"], flow["label"]).replace('"', ""))
            .collect()
    };
    let expected = ["route POST /api/v1/orders", "command orders:sync"];
    assert_eq!(labels("app/SendMail.php"), expected);
    assert_eq!(labels("app/SaveOrder.php"), expected);
    assert_eq!(labels("app/OrderController.php")[1], "route GET /api/v1/orders/{id}");
}
