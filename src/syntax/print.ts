import type { CstNode } from './cst';

/** Concatenates the leaf texts of a CST. For any parse result, equals the source. */
export function print(node: CstNode): string {
  const parts: string[] = [];
  const walk = (n: CstNode) => {
    if (n.children.length === 0) {
      if ('text' in n && typeof n.text === 'string') parts.push(n.text);
      return;
    }
    for (const c of n.children) walk(c);
  };
  walk(node);
  return parts.join('');
}
