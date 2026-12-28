import * as path from "node:path";
import type { FrameworkId } from "./FrameworkClassifier";
import { LaravelClassifier } from "./LaravelClassifier";
import { LaravelHexagonalClassifier } from "./LaravelHexagonalClassifier";
import { LaravelModularClassifier } from "./LaravelModularClassifier";
import { NestJsClassifier } from "./NestJsClassifier";
import { NextJsClassifier } from "./NextJsClassifier";
import { ReactClassifier } from "./ReactClassifier";

/**
 * Runs every classifier over a file already turned into a node. Always all of
 * them, regardless of what is selected in the HUD (see "Decision: precompute
 * every framework" in the proposal): it is cheap (regex over a path string) and
 * lets the select change in the Webview be a pure repaint, without reprocessing
 * anything.
 */
export class FrameworkRegistry {
  private readonly react = new ReactClassifier();
  private readonly nextjs = new NextJsClassifier(this.react);
  private readonly laravel = new LaravelClassifier();
  private readonly laravelHexagonal = new LaravelHexagonalClassifier(this.laravel);
  private readonly laravelModular = new LaravelModularClassifier(this.laravel);
  private readonly nestjs = new NestJsClassifier();

  /**
   * `filePath` is absolute (as the rest of the pipeline already handles it); it
   * is normalized here to be relative to `projectRoot` and to use `/` instead
   * of `\` before reaching any classifier, so none of them has to know about
   * platform path separators.
   */
  classifyAll(filePath: string, projectRoot: string, sourceText: string): Partial<Record<FrameworkId, string>> {
    const relativePath = path.relative(projectRoot, filePath).split(path.sep).join("/");

    const roles: Partial<Record<FrameworkId, string>> = {};
    const react = this.react.classify(relativePath, sourceText);
    if (react) roles.react = react;
    const nextjs = this.nextjs.classify(relativePath, sourceText);
    if (nextjs) roles.nextjs = nextjs;
    const laravel = this.laravel.classify(relativePath, sourceText);
    if (laravel) roles.laravel = laravel;
    const laravelHexagonal = this.laravelHexagonal.classify(relativePath, sourceText);
    if (laravelHexagonal) roles["laravel-hexagonal"] = laravelHexagonal;
    const laravelModular = this.laravelModular.classify(relativePath, sourceText);
    if (laravelModular) roles["laravel-modular"] = laravelModular;
    const nestjs = this.nestjs.classify(relativePath, sourceText);
    if (nestjs) roles.nestjs = nestjs;
    return roles;
  }
}
