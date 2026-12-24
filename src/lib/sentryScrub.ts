/**
 * Removes what a person typed, and the address of a self-hosted server, from the requests that
 * Sentry records: `https://my.server/api/foods?q=banana` becomes `https://other-host/api/foods`.
 *
 * Free of imports like `sentryFilter.ts`, so it runs in tests without the SDK.
 */

const OTHER_HOST = 'other-host';

type Data = Record<string, unknown>;

type ScrubbableBreadcrumb = { message?: string; data?: Data };

const ABSOLUTE_URL = /\b(https?|wss?):\/\/([^\s"'<>`/?#]+)([^\s"'<>`?#]*)([^\s"'<>`]*)/gi;
const PATH_WITH_QUERY = /(\/[\w\-.~%/()[\]:,@!$&*+;=]*)\?[^\s"'<>`]*/g;
/** Android names the server in network errors: `Unable to resolve host "my.server"`. */
const HOST_IN_ERROR = /(\bresolve host "|\bconnect to )([^\s"]*[.:/][^\s"]+)/gi;
/** Longer texts are cut, because the search for paths gets slow on them. */
const MAX_LENGTH = 5000;
/** Span attributes that hold only the query, the fragment or the host. */
const PRIVATE_KEYS =
  /^(http\.(query|fragment|host)|url\.(query|fragment)|(server|net\.peer)\.(address|name)|arguments)$/;

let selfHostedName: RegExp | null = null;

/** The server in use. Its name is removed wherever it appears, not only in URLs. */
export function setSentryInstance(instanceUrl: string | null): void {
  const name = instanceUrl?.match(/^[a-z]+:\/\/([^/?#]+)/i)?.[1];
  const host = name?.replace(/^.*@/, '').replace(/:\d+$/, '') ?? '';
  selfHostedName =
    host && scrubHost(host) === OTHER_HOST
      ? new RegExp(`(?<![\\w.-])${host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'gi')
      : null;
}

export function scrubHost(host: string): string {
  const name = host.replace(/^.*@/, '').replace(/:\d+$/, '').toLowerCase();
  return name === 'coachwatts.com' || name.endsWith('.coachwatts.com') ? name : OTHER_HOST;
}

export function scrubText(text: string): string {
  let result = text.slice(0, MAX_LENGTH);
  // The whole text is one address, so the rest after the path goes, whatever is in it.
  if (/^(\w+:\/)?\/\S*$/.test(result)) result = result.replace(/[?#].*$/, '');
  result = result
    .replace(
      ABSOLUTE_URL,
      (_match, scheme: string, host: string, path: string) =>
        `${scheme}://${scrubHost(host)}${path}`,
    )
    .replace(PATH_WITH_QUERY, '$1')
    .replace(
      HOST_IN_ERROR,
      (_match, before: string, host: string) => before + scrubHost(host.replace(/\/.*$/, '')),
    );
  return selfHostedName ? result.replace(selfHostedName, OTHER_HOST) : result;
}

function scrubData(data: Data): Data {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => !PRIVATE_KEYS.test(key))
      .map(([key, value]) => [key, typeof value === 'string' ? scrubText(value) : value]),
  );
}

export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(breadcrumb: T): T {
  return {
    ...breadcrumb,
    ...(breadcrumb.message ? { message: scrubText(breadcrumb.message) } : {}),
    ...(breadcrumb.data ? { data: scrubData(breadcrumb.data) } : {}),
  };
}

type ScrubbableEvent = {
  message?: string;
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: ScrubbableBreadcrumb[];
};

/** Error messages can quote a request, and the native SDKs add breadcrumbs of their own. */
export function scrubErrorEvent<T extends ScrubbableEvent>(event: T): T {
  return {
    ...event,
    ...(event.message ? { message: scrubText(event.message) } : {}),
    ...(event.exception?.values
      ? {
          exception: {
            ...event.exception,
            values: event.exception.values.map((entry) =>
              entry.value ? { ...entry, value: scrubText(entry.value) } : entry,
            ),
          },
        }
      : {}),
    ...(event.breadcrumbs ? { breadcrumbs: event.breadcrumbs.map(scrubBreadcrumb) } : {}),
  };
}

type ScrubbableTransaction = {
  breadcrumbs?: ScrubbableBreadcrumb[];
  spans?: { description?: string; data?: object }[];
};

export function scrubTransaction<T extends ScrubbableTransaction>(event: T): T {
  return {
    ...event,
    ...(event.breadcrumbs ? { breadcrumbs: event.breadcrumbs.map(scrubBreadcrumb) } : {}),
    ...(event.spans
      ? {
          spans: event.spans.map((span) => ({
            ...span,
            ...(span.description ? { description: scrubText(span.description) } : {}),
            ...(span.data ? { data: scrubData(span.data as Data) } : {}),
          })),
        }
      : {}),
  };
}
