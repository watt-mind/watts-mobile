/**
 * A form's values after its saved data changed: fields the athlete has edited stay, the others
 * follow. `saved` is what the form was filled with before, undefined for the first time.
 */
export function keepEdits<T extends Record<string, unknown>>(
  form: T,
  saved: T | undefined,
  next: T,
): T {
  if (!saved) return next;
  const edited = Object.entries(form).filter(([field, value]) => value !== saved[field]);
  return { ...next, ...Object.fromEntries(edited) };
}
