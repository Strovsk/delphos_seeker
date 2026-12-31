import * as path from "node:path";
import type { SerializedGraph } from "../../indexer/graph/types";
import type {
  CallFlow,
  CallKind,
  CallModule,
  CallTreeProblem,
  CallWithoutTarget,
  FileCalls,
} from "../calls/callTreeTypes";
import type { FileGraph } from "../calls/fileGraphTypes";

export interface CoreSummary {
  detectedFramework: CallModule | null;
  callLanguages: string[];
}

export interface CoreFlows {
  functions: { label: string; name: string; kind: string; line: number; frameworkRoles?: FileCalls["functions"][number]["roles"] }[];
  calls: { from: number; to: number; kind: CallKind; line: number; text: string }[];
  flows: CallFlow[];
  unlinked: CallWithoutTarget[];
}

const treeFiles = /\.(?:[cm]?[jt]sx?|php)$/i;

export function problemOf(file: string, summary: CoreSummary): CallTreeProblem | null {
  if (!treeFiles.test(file)) return "language";
  const isUnreadPhp = /\.php$/i.test(file) && !summary.callLanguages.includes("php");
  return isUnreadPhp ? "php" : null;
}

function fromOne<Item extends { line: number }>(item: Item): Item {
  return { ...item, line: item.line + 1 };
}

export function fileCallsOf(answer: CoreFlows, root: string): FileCalls {
  const prefix = `${root}/`;
  const flows = answer.flows.map((flow) => {
    const label = flow.kind === "unknown" ? path.basename(flow.entryFile) : flow.label;
    return { ...flow, label, entryFile: flow.entryFile.replace(prefix, "") };
  });
  const functions = answer.functions.map(({ label, name, kind, line, frameworkRoles }) => ({
    file: label,
    name,
    kind,
    line: line + 1,
    roles: frameworkRoles ?? {},
  }));
  return { functions, calls: answer.calls.map(fromOne), flows, withoutTarget: answer.unlinked.map(fromOne) };
}

export function fileGraphOf(graph: SerializedGraph): FileGraph {
  const nodes = graph.nodes.filter((node) => node.kind === "file");
  const places = new Map(nodes.map((node, index) => [node.id, index]));
  const seen = new Set<string>();
  const links: FileGraph["links"] = [];
  for (const { source, target } of graph.edges) {
    const from = places.get(source);
    const to = places.get(target);
    const key = `${from} ${to}`;
    if (from === undefined || to === undefined || from === to || seen.has(key)) continue;
    seen.add(key);
    links.push([from, to]);
  }
  return { files: nodes.map((node) => node.label), links };
}
