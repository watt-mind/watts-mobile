import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * What a screen reader needs and a review easily misses, checked in the source
 * of every screen and component: a role on each pressable, a name on an
 * icon-only one, and a label on each text field (a placeholder is not one — it
 * is gone as soon as the field has a value).
 *
 * `accessible={false}` marks a pressable that is not a control (a scrim, a
 * touch blocker), and a spread may carry the props, so both are skipped.
 */

const ROOTS = ['app', 'src'];
const PRESSABLES =
  /^(Pressable|AnimatedPressable|Animated\.Pressable|TouchableOpacity|TouchableWithoutFeedback)$/;
const INPUTS = /^(TextInput|BottomSheetTextInput)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['__tests__', 'test', 'dev'].includes(entry.name) ? [] : sourceFiles(full);
    }
    return /(?<!\.test)\.tsx$/.test(entry.name) ? [full] : [];
  });
}

/** Text a screen reader can read out of the element: a text child, or a `label` prop. */
function hasSpokenContent(node: ts.Node): boolean {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    if (/^(Text|AppText|Animated\.Text|Button)$/.test(node.tagName.getText())) return true;
  }
  // `{body}` / `{children}`: the content is built elsewhere.
  if (ts.isJsxExpression(node) && node.expression && ts.isIdentifier(node.expression)) {
    return ts.isJsxElement(node.parent);
  }
  return ts.forEachChild(node, (child) => hasSpokenContent(child) || undefined) ?? false;
}

export function problems(source: string, file = 'x.tsx'): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const props = new Map<string, string>();
      let spread = false;
      for (const attribute of node.attributes.properties) {
        if (ts.isJsxSpreadAttribute(attribute)) spread = true;
        else props.set(attribute.name.getText(), attribute.initializer?.getText() ?? 'true');
      }
      const report = (what: string) => {
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${file}:${line + 1} ${what}`);
      };
      const named = props.has('accessibilityLabel') || props.has('aria-label');

      if (!spread && PRESSABLES.test(tag) && props.get('accessible') !== '{false}') {
        if (!props.has('accessibilityRole') && !props.has('role')) report('pressable without role');
        const element = ts.isJsxOpeningElement(node) ? node.parent : node;
        if (!named && !hasSpokenContent(element)) report('pressable without a name');
      }
      if (!spread && INPUTS.test(tag) && !named && !props.has('accessibilityLabelledBy')) {
        report('text field without label');
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(tree);
  return found;
}

describe('accessibility guardrail', () => {
  it('gives every pressable a role and a name, and every text field a label', () => {
    const files = ROOTS.flatMap(sourceFiles);

    // A broken directory walk would make this test vacuously pass.
    expect(files.length).toBeGreaterThan(50);

    expect(
      files.flatMap((file) => problems(readFileSync(file, 'utf8'), file.split(sep).join('/'))),
    ).toEqual([]);
  });

  it('catches each of the three mistakes', () => {
    expect(problems('<Pressable><Text>Go</Text></Pressable>')).toEqual([
      'x.tsx:1 pressable without role',
    ]);
    expect(problems('<Pressable accessibilityRole="button"><Icon /></Pressable>')).toEqual([
      'x.tsx:1 pressable without a name',
    ]);
    expect(problems('<TextInput placeholder="Name" />')).toEqual([
      'x.tsx:1 text field without label',
    ]);
    expect(problems('<Pressable accessible={false} />')).toEqual([]);
  });
});
