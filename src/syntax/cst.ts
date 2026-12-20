/**
 * Concrete syntax tree for Ink sources.
 *
 * Invariants (checked by tests):
 * - Every node owns a contiguous range of source offsets (`span`, UTF-16 code units).
 * - A node's children tile its span exactly: no gaps, no overlaps.
 * - Leaves (nodes without children) carry their exact source text in `text`.
 *   `print(cst)` is the concatenation of leaf texts and equals the source.
 *
 * Convenience fields (`head`, `tags`, `divert`, …) point at nodes that are also
 * in `children`; tree walks should follow `children` only.
 */

export interface Span {
  start: number;
  end: number;
}

export type NodeId = number;

interface Base<K extends string> {
  id: NodeId;
  kind: K;
  span: Span;
  children: CstNode[];
}

// ─── Leaves ──────────────────────────────────────────────────────────────────

export type TokRole =
  | 'indent' // leading whitespace of a line
  | 'ws' // other whitespace
  | 'eol' // line terminator (\n or \r\n)
  | 'comment' // trailing `// …` comment
  | 'mark' // structural markers: ===, =, *, +, -, ~, #, ->, &, ~, !
  | 'punct' // { } [ ] : | ( ) =
  | 'name' // identifiers: knot/stitch/var/divert target/interp name
  | 'keyword' // VAR, CONST, INCLUDE, else
  | 'expr' // expressions: conditions, assignment right-hand sides, logic code
  | 'value' // tag body, VAR value, include path
  | 'params' // knot/stitch parameter list `(a, b)`
  | 'label' // choice/gather label `(name)`
  | 'gap'; // text the parser didn't expect at that position (kept verbatim)

export interface TokNode extends Base<'Tok'> {
  role: TokRole;
  text: string;
}

export type TriviaKind = 'blank' | 'comment' | 'blockComment' | 'todo' | 'bom';

/** One physical line (or the BOM) with no meaning to Ink. */
export interface TriviaNode extends Base<'Trivia'> {
  trivia: TriviaKind;
  text: string;
}

export type RawReason =
  | 'list'
  | 'external'
  | 'function'
  | 'thread'
  | 'tunnel'
  | 'inlineBlockComment'
  | 'multilineSequence'
  | 'invalidHeader'
  | 'invalidDecl'
  | 'invalidDivert'
  | 'unbalancedBraces'
  | 'strayClose'
  | 'unclosedBlock'
  | 'dashInBlock'
  | 'stitchOutsideKnot'
  | 'unexpected'
  | 'internalError';

/** Lines the editor doesn't model. Kept verbatim; only the raw editor changes them. */
export interface RawNode extends Base<'Raw'> {
  text: string;
  reason: RawReason;
}

// ─── Inline nodes ────────────────────────────────────────────────────────────

export interface TextNode extends Base<'Text'> {
  text: string;
}
export interface GlueNode extends Base<'Glue'> {
  text: string;
}
/** `{name}` or `{knot.stitch}` */
export interface InterpNode extends Base<'Interp'> {
  name: string;
  nameSpan: Span;
}
export type SequenceType = 'stopping' | 'cycle' | 'shuffle' | 'once';
/** `{a|b}` `{&a|b}` `{~a|b}` `{!a|b}` */
export interface SequenceNode extends Base<'Sequence'> {
  seqType: SequenceType;
  branches: SeqBranchNode[];
}
/** One alternative of a sequence or inline conditional. May be empty (zero width). */
export interface SeqBranchNode extends Base<'SeqBranch'> {
  inline: InlineNode[];
  divert?: InlineDivertNode;
}
/** `{cond: a}` or `{cond: a|b}` */
export interface InlineCondNode extends Base<'InlineCond'> {
  condition: string;
  conditionSpan: Span;
  branches: SeqBranchNode[];
}
/** `-> target` at the end of a line or branch */
export interface InlineDivertNode extends Base<'InlineDivert'> {
  target: string;
  targetSpan: Span;
}
/** Inline text the parser doesn't model (e.g. `{x + 1}`, tunnels). */
export interface InlineRawNode extends Base<'InlineRaw'> {
  text: string;
}
/** `# body` — `text` is the trimmed body (everything up to the next `#`). */
export interface TagNode extends Base<'Tag'> {
  text: string;
  textSpan: Span;
}

export type InlineNode =
  TextNode | GlueNode | InterpNode | SequenceNode | InlineCondNode | InlineRawNode;

// ─── Line nodes ──────────────────────────────────────────────────────────────

/** Fields shared by lines that end in content: inline text, divert, tags, comment. */
export interface TailFields {
  inline: InlineNode[];
  divert?: InlineDivertNode;
  /** Set when the text after the content isn't a modelled divert (tunnel, params…). */
  rawDivert?: InlineRawNode;
  tags: TagNode[];
  comment?: TokNode;
}

export interface VarDeclNode extends Base<'VarDecl'> {
  name: string;
  nameSpan: Span;
  value: string;
  valueSpan: Span;
}
export interface ConstDeclNode extends Base<'ConstDecl'> {
  name: string;
  nameSpan: Span;
  value: string;
  valueSpan: Span;
}
export interface IncludeNode extends Base<'Include'> {
  path: string;
  pathSpan: Span;
}

export interface KnotHeaderNode extends Base<'KnotHeader'> {
  name: string;
  nameSpan: Span;
  hasParams: boolean;
}
export interface KnotNode extends Base<'Knot'> {
  name: string;
  header: KnotHeaderNode;
  stitches: StitchNode[];
}
export interface StitchHeaderNode extends Base<'StitchHeader'> {
  name: string;
  nameSpan: Span;
  hasParams: boolean;
}
export interface StitchNode extends Base<'Stitch'> {
  name: string;
  header: StitchHeaderNode;
}

export interface ContentLineNode extends Base<'ContentLine'>, TailFields {}

export interface TagLineNode extends Base<'TagLine'> {
  tags: TagNode[];
  comment?: TokNode;
}

export type LabelStyle = 'bracketed' | 'mixed' | 'plain' | 'none';

/** `{cond}` in front of a choice's text */
export interface ChoiceCondNode extends Base<'ChoiceCond'> {
  expr: string;
  exprSpan: Span;
}

/** The text part of a choice line: `before [bracketed] after`. */
export interface ChoiceTextNode extends Base<'ChoiceText'> {
  labelStyle: Exclude<LabelStyle, 'none'>;
  before: InlineNode[];
  bracketed?: InlineNode[];
  /** Span inside the brackets (excluding `[` and `]`). */
  bracketSpan?: Span;
  after: InlineNode[];
}

export interface ChoiceHeadNode extends Base<'ChoiceHead'> {
  markers: TokNode;
  sticky: boolean;
  depth: number;
  labelName?: string;
  labelNameSpan?: Span;
  conditions: ChoiceCondNode[];
  text?: ChoiceTextNode;
  labelStyle: LabelStyle;
  divert?: InlineDivertNode;
  rawDivert?: InlineRawNode;
  tags: TagNode[];
  comment?: TokNode;
}
/** A choice line plus its body (children[0] is the head). */
export interface ChoiceNode extends Base<'Choice'> {
  head: ChoiceHeadNode;
  sticky: boolean;
  depth: number;
}

export interface GatherNode extends Base<'Gather'>, TailFields {
  markers: TokNode;
  depth: number;
  labelName?: string;
  labelNameSpan?: Span;
}

export type AssignOp = '=' | '+=' | '-=' | '++' | '--';
export interface LogicLineNode extends Base<'LogicLine'> {
  /** Everything after `~`, trimmed. */
  code: string;
  codeSpan: Span;
  assign?: {
    name: string;
    nameSpan: Span;
    op: AssignOp;
    opSpan: Span;
    expr?: string;
    exprSpan?: Span;
  };
  comment?: TokNode;
}

export interface DivertLineNode extends Base<'DivertLine'> {
  target: string;
  targetSpan: Span;
  comment?: TokNode;
}

export interface CondOpenNode extends Base<'CondOpen'>, TailFields {
  headerCond?: string;
  headerCondSpan?: Span;
}
export interface CondBranchHeadNode extends Base<'CondBranchHead'>, TailFields {
  isElse: boolean;
  condition: string;
  conditionSpan: Span;
}
export interface CondBranchNode extends Base<'CondBranch'> {
  /** True for the lines between `{…` and the first `- …:` line. */
  implicit: boolean;
  isElse: boolean;
  /** The branch condition; for the implicit branch, the header condition (if any). */
  condition?: string;
  conditionSpan?: Span;
  head?: CondBranchHeadNode;
}
export interface CondCloseNode extends Base<'CondClose'> {
  comment?: TokNode;
}
export interface CondBlockNode extends Base<'CondBlock'> {
  open: CondOpenNode;
  close: CondCloseNode;
  branches: CondBranchNode[];
  headerCond?: string;
}

export interface LayoutEntryNode extends Base<'LayoutEntry'> {
  text: string;
  isHeader: boolean;
  /** `pos` for `// @pos …`; undefined for plain comment lines and the header. */
  directive?: string;
  args: string[];
}
export interface LayoutBlockNode extends Base<'LayoutBlock'> {
  entries: LayoutEntryNode[];
}

/** Story notes at the top of the file (docs/INK_FORMAT.md §5). A leaf: `text` is its source. */
export interface NotesBlockNode extends Base<'NotesBlock'> {
  text: string;
  /** The decoded notes. */
  notes: string;
}

export interface DocumentNode extends Base<'Document'> {
  knots: KnotNode[];
  notes?: NotesBlockNode;
  layout?: LayoutBlockNode;
}

export type CstNode =
  | DocumentNode
  | TokNode
  | TriviaNode
  | RawNode
  | TextNode
  | GlueNode
  | InterpNode
  | SequenceNode
  | SeqBranchNode
  | InlineCondNode
  | InlineDivertNode
  | InlineRawNode
  | TagNode
  | VarDeclNode
  | ConstDeclNode
  | IncludeNode
  | KnotHeaderNode
  | KnotNode
  | StitchHeaderNode
  | StitchNode
  | ContentLineNode
  | TagLineNode
  | ChoiceCondNode
  | ChoiceTextNode
  | ChoiceHeadNode
  | ChoiceNode
  | GatherNode
  | LogicLineNode
  | DivertLineNode
  | CondOpenNode
  | CondBranchHeadNode
  | CondBranchNode
  | CondCloseNode
  | CondBlockNode
  | LayoutEntryNode
  | LayoutBlockNode
  | NotesBlockNode;

export type CstKind = CstNode['kind'];

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  code: 'SYN001';
  severity: Severity;
  message: string;
  span: Span;
  nodeId?: NodeId;
}
