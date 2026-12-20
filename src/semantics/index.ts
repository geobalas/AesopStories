import type { DocumentNode } from '../syntax';
import { buildGraph, type Graph, type GraphOptions } from './graph';
import { buildStory, type Story } from './model';
import { buildSymbolTable, collectUsage, type SymbolTable, type Usage } from './symbols';

export * from './model';
export * from './symbols';
export * from './graph';
export * from './conditionRows';

export interface Analysis {
  story: Story;
  symbols: SymbolTable;
  usage: Usage;
  graph: Graph;
}

/** CST → Story model, symbols, usage index and graph. Pure and synchronous. */
export function analyse(doc: DocumentNode, src: string, options: GraphOptions = {}): Analysis {
  const symbols = buildSymbolTable(doc);
  const story = buildStory(doc, src, symbols);
  return {
    story,
    symbols,
    usage: collectUsage(story, symbols),
    graph: buildGraph(story, options),
  };
}
