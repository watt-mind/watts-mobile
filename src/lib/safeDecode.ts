/** `decodeURIComponent` that keeps a malformed value as it is: links and pushes come from outside. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
