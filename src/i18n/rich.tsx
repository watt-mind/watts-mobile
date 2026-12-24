import { Fragment, type ReactNode } from 'react';

import { t } from './index';

/**
 * One sentence with links or bold words in it, so that translations can move them:
 * `tRich('I accept the <terms>Terms</terms>.', { terms: (text) => <Text>{text}</Text> })`.
 */
export function tRich(
  message: string,
  tags: Record<string, (text: string) => ReactNode>,
): ReactNode {
  // Splitting on the two groups gives: text, tag, tagged text, text, tag, …
  const parts = t(message).split(/<(\w+)>(.*?)<\/\1>/);
  return parts.map((part, index) => {
    if (index % 3 === 1) return null;
    if (index % 3 === 0) return part;
    const tag = parts[index - 1] ?? '';
    return <Fragment key={index}>{tags[tag]?.(part) ?? part}</Fragment>;
  });
}
