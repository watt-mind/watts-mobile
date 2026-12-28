import { generateId } from 'ai';
/** After that, the same entry again is more likely a second one than a retry. */
const RETRY_MS = 15 * 60 * 1000;

/** Retries keep both the request id and the original timestamp. */
export function entryRetry<T>(newId: () => string = generateId) {
  let last: { key: string; payload: T; at: number } | undefined;
  return async <R>(entry: unknown, build: (id: string) => T, send: (payload: T) => Promise<R>) => {
    const key = JSON.stringify(entry);
    const isRetry = last?.key === key && Date.now() - last.at < RETRY_MS;
    const attempt = isRetry ? last! : { key, payload: build(newId()), at: Date.now() };
    last = attempt;
    const saved = await send(attempt.payload);
    if (last === attempt) last = undefined;
    return saved;
  };
}
