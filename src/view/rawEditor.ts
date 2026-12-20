/**
 * The raw Ink editor's preview (docs/UI_SPEC.md §6): the story as it would be
 * with a scene's text replaced, the parse problems inside that text (by
 * editor line), and whether the header now names a different scene. Pure.
 */
import { applyPatches, computePatches, type Sources } from '../edits';
import { analyse } from '../semantics';
import { parse, type Severity } from '../syntax';

export interface RawDiagnostic {
  /** 1-based line in the editor. */
  line: number;
  severity: Severity;
  message: string;
}

export interface RawPreview {
  /** The whole story with the edit applied (what Apply would produce). */
  ink: string;
  /** 1-based line of the scene's first line in `ink`. */
  firstLine: number;
  /** Number of lines of the scene text. */
  lineCount: number;
  diagnostics: RawDiagnostic[];
  /** Set when the first line names another scene (references aren't updated). */
  renamedTo?: string;
  /** Set when the text no longer starts with a scene header. */
  noHeader?: boolean;
}

const lineOf = (src: string, offset: number) => {
  let n = 1;
  for (let i = 0; i < offset && i < src.length; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
};

const HEADER = /^\s*={2,}\s*(\w+)/;

export function previewSceneEdit(sources: Sources, scene: string, text: string): RawPreview {
  const { cst } = parse(sources.ink);
  const { story } = analyse(cst, sources.ink);
  const knot = story.knots.find((k) => k.name === scene);
  const r = computePatches(sources, cst, story, { type: 'replaceSceneText', name: scene, text });
  const ink = r.patches.length ? applyPatches(sources, r.patches).ink : sources.ink;
  // Where the scene text starts: the patch start, or (unchanged) the knot's own start.
  let start = r.patches[0]?.start;
  if (start === undefined && knot) {
    let found: number | undefined;
    const walk = (n: (typeof cst.children)[number]) => {
      if (found === undefined && n.id === knot.cstId) found = n.span.start;
      n.children.forEach(walk);
    };
    cst.children.forEach(walk);
    start = found;
  }
  const from = start ?? 0;
  const firstLine = lineOf(ink, from);
  const lineCount = text.replace(/\r?\n$/, '').split(/\r\n|\r|\n/).length;
  const end = from + (r.patches[0]?.text.length ?? text.length);
  const diagnostics = parse(ink)
    .diagnostics.filter((d) => d.span.start >= from && d.span.start < end)
    .map((d) => ({
      line: lineOf(ink, d.span.start) - firstLine + 1,
      severity: d.severity,
      message: d.message,
    }));
  const header = HEADER.exec(text.split(/\r\n|\r|\n/)[0] ?? '');
  return {
    ink,
    firstLine,
    lineCount,
    diagnostics,
    ...(header && header[1] !== scene ? { renamedTo: header[1] } : {}),
    ...(!header ? { noHeader: true } : {}),
  };
}

/** A compiler message's line as an editor line, if it falls inside the scene. */
export function editorLine(p: RawPreview, storyLine: number): number | undefined {
  const l = storyLine - p.firstLine + 1;
  return l >= 1 && l <= p.lineCount ? l : undefined;
}
