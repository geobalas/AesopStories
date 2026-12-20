/**
 * Simple Ink highlighting for CodeMirror (a stream parser, as CLAUDE.md §3
 * allows): headers, reply / rejoin markers, diverts, tags, logic, conditions,
 * comments.
 */
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

interface State {
  blockComment: boolean;
}

export const inkLanguage = StreamLanguage.define<State>({
  name: 'ink',
  startState: () => ({ blockComment: false }),
  token(stream, state) {
    if (state.blockComment) {
      if (stream.match(/.*?\*\//)) state.blockComment = false;
      else stream.skipToEnd();
      return 'comment';
    }
    if (stream.sol()) {
      stream.eatSpace();
      if (stream.match(/={2,}.*$/)) return 'heading';
      if (stream.match(/=\s*\w+/)) return 'heading';
      if (stream.match(/^(?:[*+]\s*)+/)) return 'keyword';
      if (stream.match(/^(?:-(?!>)\s*)+/)) return 'keyword';
      if (stream.match(/^~.*?(?=\/\/|$)/)) return 'variableName';
      if (stream.match(/^(?:VAR|CONST|INCLUDE|LIST|EXTERNAL)\b/)) return 'keyword';
    }
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.blockComment = true;
      return 'comment';
    }
    if (stream.match(/\\./)) return null;
    if (stream.match(/->\s*[\w.]*/)) return 'link';
    if (stream.match(/#[^#/]*/)) return 'meta';
    if (stream.match(/\{[^{}:|]*:/)) return 'bracket';
    if (stream.match(/[{}|]/)) return 'bracket';
    if (stream.match('<>')) return 'operator';
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';
    stream.next();
    return null;
  },
});

const style = HighlightStyle.define([
  { tag: t.heading, color: 'var(--accent)', fontWeight: '600' },
  { tag: t.keyword, color: 'var(--amber)', fontWeight: '600' },
  { tag: t.link, color: 'var(--accent)' },
  { tag: t.meta, color: 'var(--muted)' },
  { tag: t.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: t.bracket, color: 'var(--amber)' },
  { tag: t.variableName, color: '#9b6fd6' },
  { tag: t.string, color: '#5a9e6f' },
  { tag: t.operator, color: 'var(--muted)' },
]);

export const inkHighlighting = syntaxHighlighting(style);
