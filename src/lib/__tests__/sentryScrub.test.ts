import { describe, expect, it } from 'vitest';

import {
  scrubBreadcrumb,
  scrubErrorEvent,
  scrubText,
  scrubTransaction,
  setSentryInstance,
} from '../sentryScrub';

describe('scrubText', () => {
  it.each([
    ['https://coachwatts.com/api/foods?q=banana%20bread#top', 'https://coachwatts.com/api/foods'],
    ['https://ada:pw@power.home.example:8443/api/foods?q=x', 'https://other-host/api/foods'],
    ['http://192.168.1.20:3099', 'http://other-host'],
    ['https://coachwatts.com.evil.example/a', 'https://other-host/a'],
    ['Failed: "https://my.server/api/a?b=c", retry', 'Failed: "https://other-host/api/a", retry'],
    ['GET /api/foods?q=banana failed', 'GET /api/foods failed'],
    ['/(app)/activity/[id]?title=Morning', '/(app)/activity/[id]'],
    ['Did it work? Yes', 'Did it work? Yes'],
    [
      "https://coachwatts.com/api/foods?q=baker's yeast".replace(' ', '%20'),
      'https://coachwatts.com/api/foods',
    ],
    ['Unable to connect to device.', 'Unable to connect to device.'],
    ['/api/a,b:c?q=secret', '/api/a,b:c'],
    [
      'Unable to resolve host "my.server": No address',
      'Unable to resolve host "other-host": No address',
    ],
    ['Failed to connect to my.server/192.168.1.5:3099', 'Failed to connect to other-host'],
    ['Failed to connect to coachwatts.com/1.2.3.4:443', 'Failed to connect to coachwatts.com'],
  ])('%s', (input, expected) => {
    expect(scrubText(input)).toBe(expected);
  });
});

it('removes the name of the server in use from any text', () => {
  setSentryInstance('https://Watts.Home.Example:8443');
  expect(scrubText('Hostname watts.home.example not verified')).toBe(
    'Hostname other-host not verified',
  );
  setSentryInstance('https://home');
  expect(scrubText('homepage of home')).toBe('homepage of other-host');
  setSentryInstance('https://coachwatts.com');
  expect(scrubText('Hostname coachwatts.com not verified')).toBe(
    'Hostname coachwatts.com not verified',
  );
});

it('stays fast on a long text full of slashes', () => {
  const start = performance.now();
  scrubText('/'.repeat(1_000_000) + ' x');
  expect(performance.now() - start).toBeLessThan(500);
});

describe('Sentry data', () => {
  it('cleans breadcrumbs and drops raw console arguments', () => {
    expect(
      scrubBreadcrumb({
        category: 'xhr',
        message: 'to https://my.server/x?y=1',
        data: {
          url: 'https://my.server/api/foods?q=x',
          status_code: 500,
          'http.query': 'q=x',
          arguments: [{ email: 'a' }],
        },
      }),
    ).toEqual({
      category: 'xhr',
      message: 'to https://other-host/x',
      data: { url: 'https://other-host/api/foods', status_code: 500 },
    });
  });

  it('cleans error messages and leaves stack frames alone', () => {
    const stacktrace = { frames: [{ filename: 'app:///main.jsbundle' }] };
    const event = scrubErrorEvent({
      exception: { values: [{ type: 'Error', value: 'at https://my.server/a?b=c', stacktrace }] },
      breadcrumbs: [{ data: { url: 'https://my.server/a?b=c' } }],
    });
    expect(event.exception.values[0]).toEqual({
      type: 'Error',
      value: 'at https://other-host/a',
      stacktrace,
    });
    expect(event.breadcrumbs[0]?.data?.url).toBe('https://other-host/a');
  });

  it('cleans the requests of a transaction', () => {
    const event = scrubTransaction({
      spans: [
        {
          description: 'GET https://my.server/api/foods?q=x',
          data: { 'http.url': 'https://my.server/api/foods?q=x', 'server.address': 'my.server' },
        },
      ],
    });
    expect(event.spans[0]).toEqual({
      description: 'GET https://other-host/api/foods',
      data: { 'http.url': 'https://other-host/api/foods' },
    });
  });
});
