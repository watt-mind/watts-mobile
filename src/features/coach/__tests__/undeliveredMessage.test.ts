import { describe, expect, it, vi } from 'vitest';

import { createUndeliveredMessage, hasArrived } from '../undeliveredMessage';

const message = { text: 'How was my ride?', attachments: [], seeded: false, session: null };
const URL = 'https://coachwatts.com/api/chat/messages';

describe('createUndeliveredMessage', () => {
  it('gives a message back once when the server refused it', async () => {
    const undelivered = createUndeliveredMessage(
      vi.fn(async () => new Response('', { status: 500 })),
    );
    undelivered.hold(message);
    await undelivered.fetch(URL);
    expect(undelivered.take()).toEqual({ ...message, refused: true });
    expect(undelivered.take()).toBeNull();
  });

  it('gives a message back when there was no connection', async () => {
    const undelivered = createUndeliveredMessage(
      vi.fn(async () => {
        throw new TypeError('Network request failed');
      }),
    );
    undelivered.hold(message);
    await expect(undelivered.fetch(URL)).rejects.toThrow();
    expect(undelivered.take()).toEqual({ ...message, refused: false });
  });

  it('keeps nothing once the server accepted it, even if the answer breaks off later', async () => {
    const undelivered = createUndeliveredMessage(vi.fn(async () => new Response('data')));
    undelivered.hold(message);
    await undelivered.fetch(URL);
    expect(undelivered.take()).toBeNull();
  });
});

describe('hasArrived', () => {
  it('finds the message on the server by its id', async () => {
    const load = async () => [{ id: 'm1' }];
    expect(await hasArrived('m1', load)).toBe(true);
    expect(await hasArrived('m2', load)).toBe(false);
  });

  it('counts as not arrived without a connection', async () => {
    const offline = async () => {
      throw new TypeError('Network request failed');
    };
    expect(await hasArrived('m1', offline)).toBe(false);
  });
});
