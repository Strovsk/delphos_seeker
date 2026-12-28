import type { FrameworkClassifier, FrameworkId } from "./FrameworkClassifier";

/**
 * Laravel directory conventions, purely by path, with no need to understand PHP
 * (`PhpLanguageModule` itself does not try either: see
 * `indexer/languages/php/index.ts`). The patterns match any stretch of the
 * relative path, not only from the project root (same reasoning as Next/React:
 * a monorepo with Laravel in a subfolder keeps working).
 *
 * Not every role has its own color (see `src/graph/frameworkRoleColors.ts`:
 * there are only 6 chromatic colors available in the VS Code theme). Those
 * without one are still recorded in `metadata.frameworkRoles.laravel` and show
 * up in the details card; they just do not paint the node differently from the
 * default `file` color.
 */
export class LaravelClassifier implements FrameworkClassifier {
  readonly id: FrameworkId = "laravel";

  classify(relativePath: string, _sourceText: string): string | undefined {
    // Single extension filter at the top, for the same reason as in
    // ReactClassifier: the patterns below match by folder segment
    // (`app/Models/`, `app/Jobs/`...), and without this a file in another
    // language sitting in a directory with the same name (a plausible
    // coincidence in a monorepo) would be classified as Laravel.
    if (!relativePath.endsWith(".php")) return undefined;

    if (/(^|\/)routes\/[^/]+\.php$/.test(relativePath)) return "route";
    if (/(^|\/)app\/Http\/Middleware\//.test(relativePath)) return "middleware";
    if (/(^|\/)app\/Http\/Controllers\//.test(relativePath)) return "controller";
    if (/(^|\/)app\/Http\/Requests\//.test(relativePath)) return "form-request";
    if (/(^|\/)app\/Models\//.test(relativePath)) return "model";
    if (/\.blade\.php$/.test(relativePath)) return "view";
    if (/(^|\/)app\/Jobs\//.test(relativePath)) return "job";
    if (/(^|\/)database\/migrations\//.test(relativePath)) return "migration";
    if (/(^|\/)database\/seeders\//.test(relativePath)) return "seeder";
    if (/(^|\/)database\/factories\//.test(relativePath)) return "factory";
    if (/(^|\/)app\/Events\//.test(relativePath)) return "event";
    if (/(^|\/)app\/Listeners\//.test(relativePath)) return "listener";
    if (/(^|\/)app\/Providers\//.test(relativePath)) return "provider";
    if (/(^|\/)app\/Policies\//.test(relativePath)) return "policy";
    if (/(^|\/)app\/Console\//.test(relativePath)) return "command";
    if (/(^|\/)app\/(.*\/)?Repositor(y|ies)\//.test(relativePath) || /Repository\.php$/.test(relativePath)) {
      return "repository";
    }
    if (/(^|\/)app\/Services?\//.test(relativePath)) return "service";
    if (/(^|\/)app\/Actions\//.test(relativePath)) return "action";
    if (/(^|\/)app\/Http\/Resources?\//.test(relativePath)) return "resource";
    if (/(^|\/)app\/(Notifications|Mail)\//.test(relativePath)) return "notification";
    if (/(^|\/)app\/Exceptions?\//.test(relativePath)) return "exception";
    if (/(^|\/)app\/Enums?\//.test(relativePath)) return "enum";
    if (/(^|\/)app\/DTOs?\//i.test(relativePath)) return "dto";
    if (/(^|\/)app\/ValueObjects?\//.test(relativePath)) return "value-object";
    if (/(^|\/)app\/Casts\//.test(relativePath)) return "cast";
    if (/(^|\/)app\/(Contracts|Interfaces)\//.test(relativePath)) return "contract";
    if (/(^|\/)app\/(Traits|Concerns)\//.test(relativePath)) return "trait";
    if (/(^|\/)app\/((Http\/)?Helpers?|Support|Utils?)\//.test(relativePath)) return "util";
    if (/(^|\/)(config|bootstrap)\//.test(relativePath)) return "config";
    if (/(^|\/)lang\//.test(relativePath)) return "translation";
    return undefined;
  }
}
