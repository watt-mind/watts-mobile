import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { KNOWN_TERMS } from '@/src/i18n/knownTerms';

export type CatalogKey = { text: string; plural: boolean; where: string };

const ROOT = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}

/** Every key the code asks the catalogs for, and the calls whose text can't be read. */
export function collectCatalogKeys(): { keys: Map<string, CatalogKey>; unreadable: string[] } {
  const keys = new Map<string, CatalogKey>();
  const unreadable: string[] = [];
  for (const text of KNOWN_TERMS) keys.set(text, { text, plural: false, where: 'knownTerms.ts' });

  for (const file of ['app', 'src', 'widgets'].flatMap((dir) =>
    sourceFiles(path.join(ROOT, dir)),
  )) {
    if (path.dirname(file).endsWith('src/i18n')) continue;
    const code = readFileSync(file, 'utf8');
    if (!code.includes('@/src/i18n')) continue;
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        const literal = (index: number): string | null => {
          const arg = node.arguments[index];
          return arg && ts.isStringLiteralLike(arg) ? arg.text : null;
        };
        if (name === 't' || name === 'tRich' || name === 'tn' || name === 'tc') {
          const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          const where = `${path.relative(ROOT, file)}:${line}`;
          const text = literal(name === 'tn' ? 2 : name === 'tc' ? 1 : 0);
          const context = name === 'tc' ? literal(0) : null;
          if (text === null || (name === 'tc' && context === null)) {
            unreadable.push(where);
          } else {
            const key = context === null ? text : `${text}##${context}`;
            keys.set(key, { text, plural: name === 'tn', where });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { keys, unreadable };
}
