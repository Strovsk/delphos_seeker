import * as vscode from "vscode";
import { CallsPanel } from "./callsPanel/CallsPanel";
import { GraphPanel } from "./panel/GraphPanel";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("delphos.openCalls", () => CallsPanel.show(context)),
    vscode.commands.registerCommand("delphos.callsFromFile", (uri?: vscode.Uri) => CallsPanel.show(context, uri)),

    vscode.commands.registerCommand("delphos.openGraph", () => {
      GraphPanel.createOrShow(context);
    }),

    /**
     * Context menu for the Explorer and the editor tab.
     *
     * It exists because dragging a file into the panel is a fragile interaction
     * in VS Code: during a drag the workbench turns off the Webview's
     * `pointer-events`, so the workbench gets the drop and opens the file in
     * the editor. Only while Shift is held does the Webview receive the event
     * again (microsoft/vscode#209211). This command does the same thing without
     * depending on that trick.
     */
    vscode.commands.registerCommand("delphos.graphFromFile", (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!target) {
        vscode.window.showWarningMessage("Delphos: no file selected.");
        return;
      }
      GraphPanel.openForFile(context, target.fsPath);
    }),

    vscode.commands.registerCommand("delphos.graphFromActiveFile", () => {
      const active = vscode.window.activeTextEditor?.document.uri;
      if (!active) {
        vscode.window.showWarningMessage("Delphos: open a file to build the graph from it.");
        return;
      }
      GraphPanel.openForFile(context, active.fsPath);
    }),

    vscode.commands.registerCommand("delphos.indexWorkspace", () => {
      GraphPanel.openAndIndexWorkspace(context);
    })
  );
}

export function deactivate(): void {
  CallsPanel.current?.close();
  GraphPanel.currentPanel?.dispose();
}
