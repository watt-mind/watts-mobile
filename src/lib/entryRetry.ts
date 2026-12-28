import { generateId } from 'ai';
/** Retries keep both the request id and the original timestamp. */
export function entryRetry<T>() {
  let last: { key: string; payload: T } | undefined;
  return async <R>(entry: unknown, build: (id: string) => T, send: (payload: T) => Promise<R>) => {
    const key = JSON.stringify(entry);
    const attempt = last?.key === key ? last : { key, payload: build(generateId()) };
    last = attempt;
    const saved = await send(attempt.payload);
    if (last === attempt) last = undefined;
    return saved;
  };
}
