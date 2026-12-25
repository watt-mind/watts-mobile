import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Link = { data: { id: string } };
type Payload = { attributes: Record<string, unknown>; relationships: Record<string, Link> };
type Call = [path: string, method?: string, data?: Payload];
type Place = { language: string; imageType: string };
type Upload = Place & { aiGeneratedState: string; media: { body: AsyncIterable<Buffer> } };

const script = pathToFileURL(path.resolve('scripts/store-pictures.mjs')).href;
const api = pathToFileURL(path.resolve('scripts/store-api.mjs')).href;
const pictures = await import(script);
const { STORE_LOCALES } = await import(api);

const SCREENS = ['today', 'coach', 'plan', 'workout', 'fuel', 'activity'];
const GROUP = 'LARGE_IPHONE';
let folder: string;
let serial = 0;

/** The first bytes of a PNG, which is all that the script reads, and something to tell them apart. */
function png(width: number, height: number, colorType = 2) {
  const data = Buffer.alloc(40);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(data);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  data[24] = 8;
  data[25] = colorType;
  data.writeUInt32BE((serial += 1), 32);
  return data;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  folder = mkdtempSync(path.join(tmpdir(), 'store-pictures-'));
  for (const kind of ['apple', 'google', 'banner']) mkdirSync(path.join(folder, kind));
  for (const language of Object.keys(STORE_LOCALES)) {
    SCREENS.forEach((name, i) => {
      const file = `${language}-${i + 1}-${name}.png`;
      writeFileSync(path.join(folder, 'apple', file), png(1320, 2868));
      writeFileSync(path.join(folder, 'google', file), png(1080, 1920));
    });
    writeFileSync(path.join(folder, 'banner', `${language}-banner.png`), png(1024, 500));
  }
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('store pictures', () => {
  it('have a description for screen readers in every app language', () => {
    expect(pictures.findDescriptionProblems()).toEqual([]);
  });

  it('are checked before anything is sent', () => {
    expect(pictures.findPictureProblems(folder)).toEqual([]);
    rmSync(path.join(folder, 'apple', 'de-1-today.png'));
    writeFileSync(path.join(folder, 'google', 'de-1-today.png'), png(1080, 1919));
    writeFileSync(path.join(folder, 'banner', 'de-banner.png'), png(1024, 500, 6));
    const problems = pictures.findPictureProblems(folder).join('\n');
    expect(problems).toContain('de-1-today.png: missing');
    expect(problems).toContain('de-1-today.png: 1080×1919, expected 1080×1920');
    expect(problems).toContain('de-banner.png: needs 24-bit color without transparency');
  });
});

/** An App Store Connect that remembers its library and the pictures of each language. */
function fakeApple() {
  const images: { id: string; attributes: Record<string, unknown> }[] = [];
  const locales: string[] = Object.values<{ apple: string[] }>(STORE_LOCALES).flatMap(
    (entry) => entry.apple,
  );
  const pages = new Map(
    locales.map((locale) => [
      locale,
      [{ id: `old-${locale}`, group: 'SMALLER_IPHONE', image: 'old' }],
    ]),
  );
  images.push({ id: 'old', attributes: { referenceName: 'old look', state: 'APPROVED' } });
  const calls: Call[] = [];
  const request = async (...call: Call): Promise<unknown> => {
    const [url, method = 'GET', data] = call;
    if (method !== 'GET') calls.push(call);
    if (url === 'appAssetLibraryRefData') {
      const dimensions = { minWidth: 1320, minHeight: 2868 };
      const attributes = {
        imageSpecs: [{ specId: 'spec', dimensions }],
        placementProfileGroups: [
          {
            placementProfileGroupId: GROUP,
            platform: 'IPHONE_APP_STORE',
            displayClassId: 'IPHONE_DYNAMIC_ISLAND_LARGE_DISPLAY',
          },
        ],
        placementTypes: [
          {
            placementTypeId: 'APP_SCREENSHOT',
            specMappings: [{ placementGroupId: GROUP, specs: ['spec'] }],
          },
        ],
      };
      return { data: [{ attributes }] };
    }
    if (url.endsWith('/assetLibrary')) return { data: { id: 'library' } };
    if (url.includes('/appStoreVersionLocalizations?')) {
      return { data: locales.map((locale) => ({ id: locale, attributes: { locale } })) };
    }
    if (url.includes('/images?')) {
      const name = decodeURIComponent(url.split('=')[1]!);
      return { data: images.filter((image) => image.attributes.referenceName === name) };
    }
    if (url === 'appAssetLibraryImages') {
      const uploadOperations = [
        { method: 'PUT', url: 'https://upload.test', offset: 0, length: 40, requestHeaders: [] },
      ];
      const attributes = { ...data!.attributes, state: 'AWAITING_UPLOAD', uploadOperations };
      const image = { id: `image-${images.length}`, attributes };
      images.push(image);
      return { data: image };
    }
    if (url.startsWith('appAssetLibraryImages/')) {
      const image = images.find((item) => url.endsWith(`/${item.id}`))!;
      if (data?.attributes.uploaded) image.attributes.state = 'PREPARE_FOR_SUBMISSION';
      return { data: image };
    }
    if (url.includes('/placements?')) {
      const placed = pages.get(url.split('/')[1]!)!;
      return {
        data: placed.map(({ id, group, image }) => ({
          id,
          attributes: { placementGroup: group },
          relationships: { image: { data: { id: image } } },
        })),
        included: images,
      };
    }
    if (url.startsWith('appAssetLibraryPlacements/')) {
      for (const [locale, placed] of pages) {
        pages.set(
          locale,
          placed.filter(({ id }) => !url.endsWith(`/${id}`)),
        );
      }
      return {};
    }
    if (url === 'appAssetLibraryPlacements') {
      const image = data!.relationships.image!;
      const page = data!.relationships.appStoreVersionLocalization!;
      const id = `placement-${calls.length}`;
      const group = String(data!.attributes.placementGroup);
      pages.get(page.data.id)!.push({ id, group, image: image.data.id });
      return { data: { type: 'appAssetLibraryPlacements', id } };
    }
    if (url === 'appAssetLibraryPlacementOrderingRequests') return {};
    throw new Error(`Unexpected call: ${method} ${url}`);
  };
  const shown = (locale: string) =>
    pages.get(locale)!.map(({ image }) => {
      const found = images.find((item) => item.id === image)!;
      return String(found.attributes.referenceName).split(' ')[0];
    });
  return { request, calls, images, shown };
}

describe('App Store pictures', () => {
  const place = (request: unknown, commit: boolean) =>
    pictures.placeApplePictures(request, {
      app: { id: 'app' },
      appVersion: { id: 'version' },
      folder,
      commit,
    });

  it('replace the old ones in every language, in order', async () => {
    const upload = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', upload);
    const apple = fakeApple();
    await place(apple.request, true);
    expect(apple.shown('de-DE')).toEqual(SCREENS.map((name) => `de-${name}`));
    // Both kinds of Spanish use the same six files.
    expect(apple.shown('es-MX')).toEqual(apple.shown('es-ES'));
    expect(upload).toHaveBeenCalledTimes(60);

    apple.calls.length = 0;
    await place(apple.request, true);
    expect(apple.calls).toEqual([]);
  });

  it('stay as they are without --commit', async () => {
    const apple = fakeApple();
    await place(apple.request, false);
    expect(apple.calls).toEqual([]);
  });
});

describe('Google Play pictures', () => {
  function fakePlay(languages: string[]) {
    const live = new Map<string, { sha256: string }[]>();
    const key = (at: Place) => `${at.language} ${at.imageType}`;
    const upload = vi.fn(async (at: Upload) => {
      const chunks: Buffer[] = [];
      for await (const chunk of at.media.body) chunks.push(chunk);
      const sha256 = createHash('sha256').update(Buffer.concat(chunks)).digest('hex');
      live.set(key(at), [...(live.get(key(at)) ?? []), { sha256 }]);
    });
    const edits = {
      listings: {
        list: async () => ({ data: { listings: languages.map((language) => ({ language })) } }),
      },
      images: {
        list: async (at: Place) => ({ data: { images: live.get(key(at)) } }),
        deleteall: vi.fn(async (at: Place) => void live.delete(key(at))),
        upload,
      },
    };
    return { edits, upload };
  }
  const all: string[] = Object.values<{ google: string[] }>(STORE_LOCALES).flatMap(
    (entry) => entry.google,
  );

  it('are sent once and say which ones were made with AI', async () => {
    const { edits, upload } = fakePlay(all);
    const options = { folder, commit: true, aiGenerated: ['banner'] };
    expect(await pictures.placeGooglePictures(edits, {}, options)).toBe(all.length * 2);
    expect(upload).toHaveBeenCalledTimes(all.length * 7);
    const stateOf = (imageType: string) =>
      upload.mock.calls.find(([at]) => at.imageType === imageType)![0].aiGeneratedState;
    expect(stateOf('featureGraphic')).toBe('aiGeneratedStateAiGeneratedDeveloperAttested');
    expect(stateOf('phoneScreenshots')).toBe('aiGeneratedStateNotAiGenerated');
    expect(await pictures.placeGooglePictures(edits, {}, options)).toBe(0);
  });

  it('wait for the texts of a new language', async () => {
    const { edits, upload } = fakePlay(['en-US']);
    const options = { folder, commit: true, aiGenerated: [] };
    await expect(pictures.placeGooglePictures(edits, {}, options)).rejects.toThrow(
      'Send the texts first',
    );
    expect(upload).not.toHaveBeenCalled();
    expect(await pictures.placeGooglePictures(edits, {}, { ...options, commit: false })).toBe(2);
  });
});
