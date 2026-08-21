import * as path from "node:path";
import type { LanguageModule } from "../languages/LanguageModule";

/**
 * Maps a file extension -> the LanguageModule responsible for it.
 */
export class LanguageRegistry {
  private readonly byExtension = new Map<string, LanguageModule>();

  register(module: LanguageModule): void {
    for (const extension of module.extensions) {
      this.byExtension.set(extension, module);
    }
  }

  getForFile(filePath: string): LanguageModule | undefined {
    return this.byExtension.get(path.extname(filePath));
  }

  get all(): LanguageModule[] {
    return [...new Set(this.byExtension.values())];
  }
}
