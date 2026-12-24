import { vi } from 'vitest';

const items = new Map<string, string>();

export const getItemAsync = vi.fn(async (key: string) => items.get(key) ?? null);
export const setItemAsync = vi.fn(async (key: string, value: string) => {
  items.set(key, value);
});
export const deleteItemAsync = vi.fn(async (key: string) => {
  items.delete(key);
});
