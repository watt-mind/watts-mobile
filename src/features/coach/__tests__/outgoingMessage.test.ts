import { describe, expect, it, vi } from 'vitest';

import { createOutgoingMessage, isSameMessage } from '../outgoingMessage';

const message = {
  id: 'm1',
  text: 'How was my ride?',
  attachments: [],
  seeded: false,
  discussion: null,
};
const URL = 'https://coachwatts.com/api/chat/messages';

describe('createOutgoingMessage', () => {
  it('gives a message back once when the server refused it', async () => {
    const outgoing = createOutgoingMessage(vi.fn(async () => new Response('', { status: 500 })));
    outgoing.hold(message);
    await outgoing.fetch(URL);
    expect(outgoing.take()).toEqual({ ...message, accepted: false });
    expect(outgoing.take()).toBeNull();
  });

  it('gives a message back when there was no connection', async () => {
    const outgoing = createOutgoingMessage(
      vi.fn(async () => {
        throw new TypeError('Network request failed');
      }),
    );
    outgoing.hold(message);
    await expect(outgoing.fetch(URL)).rejects.toThrow();
    expect(outgoing.take()).toEqual({ ...message, accepted: false });
  });

  it('knows that the server accepted it when the answer breaks off later', async () => {
    const outgoing = createOutgoingMessage(vi.fn(async () => new Response('data')));
    outgoing.hold(message);
    await outgoing.fetch(URL);
    expect(outgoing.take()).toEqual({ ...message, accepted: true });
  });
});

describe('isSameMessage', () => {
  const failed = { ...message, accepted: false };
  const photo = { id: 'p', localUri: 'file:///p.jpg', mediaType: 'image/jpeg', filename: 'p.jpg' };

  it('is true only for an unchanged message that was not accepted', () => {
    expect(isSameMessage(failed, message)).toBe(true);
    expect(isSameMessage({ ...failed, accepted: true }, message)).toBe(false);
    expect(isSameMessage(failed, { ...message, text: 'How was my run?' })).toBe(false);
    expect(isSameMessage(failed, { ...message, attachments: [photo] })).toBe(false);
  });

  it('tells the same prompt about two workouts apart', () => {
    const about = (id: string) => ({ session: { kind: 'planned' as const, id, title: id } });
    const tempo = about('tempo');
    expect(isSameMessage({ ...failed, discussion: tempo }, { ...message, discussion: tempo })).toBe(
      true,
    );
    expect(
      isSameMessage({ ...failed, discussion: tempo }, { ...message, discussion: about('hills') }),
    ).toBe(false);
  });
});
