#!/usr/bin/env node
/**
 * The pictures of the App Store and Google Play pages, in every app language. See store/README.md.
 *
 *   node scripts/store-pictures.mjs check
 *   node scripts/store-pictures.mjs google                  # show what would change
 *   node scripts/store-pictures.mjs google --ai-generated banner --commit
 *   node scripts/store-pictures.mjs apple --version 0.1.2   # show what would change
 *   node scripts/store-pictures.mjs apple --version 0.1.2 --commit
 *
 * --from <folder> names the folder with the pictures; the default is dist/store-pictures.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { connectApple, findAppleVersion, ROOT, STORE_LOCALES, withPlayEdit } from './store-api.mjs';

/** In the order in which the stores show them. */
const SCREENS = ['today', 'coach', 'plan', 'workout', 'fuel', 'activity'];
const SIZES = { apple: [1320, 2868], google: [1080, 1920], banner: [1024, 500] };
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DESCRIPTION = 140;
const PNG_SIGNATURE = '89504e470d0a1a0a';
const RGB = 2;

/** Every picture of one language: six for each store and Google's banner. */
export function listPictures(folder, language) {
  const picture = (kind, name, file) => {
    const path = join(folder, kind, file);
    const data = existsSync(path) ? readFileSync(path) : null;
    const sha256 = data && createHash('sha256').update(data).digest('hex');
    return { kind, name: `${language}-${name}`, path, data, sha256 };
  };
  const screens = (store) =>
    SCREENS.map((name, i) => picture(store, name, `${language}-${i + 1}-${name}.png`));
  return {
    apple: screens('apple'),
    google: screens('google'),
    banner: picture('banner', 'banner', `${language}-banner.png`),
  };
}

function findPictureProblem({ kind, data }) {
  if (!data) return 'missing';
  if (data.length < 26 || data.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) return 'not a PNG';
  const [width, height] = SIZES[kind];
  const size = [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (size[0] !== width || size[1] !== height) {
    return `${size.join('×')}, expected ${width}×${height}`;
  }
  if (data[24] !== 8 || data[25] !== RGB) return 'needs 24-bit color without transparency';
  if (data.length > MAX_BYTES) return 'larger than 8 MB';
  return null;
}

/** Returns one line per problem; an empty list means that both stores accept the pictures. */
export function findPictureProblems(folder) {
  const problems = [];
  const seen = new Map();
  for (const language of Object.keys(STORE_LOCALES)) {
    const { apple, google, banner } = listPictures(folder, language);
    for (const picture of [...apple, ...google, banner]) {
      const problem = findPictureProblem(picture);
      if (problem) problems.push(`${picture.path}: ${problem}`);
      else if (seen.has(picture.sha256)) {
        problems.push(`${picture.path}: same picture as ${seen.get(picture.sha256)}`);
      } else seen.set(picture.sha256, picture.path);
    }
  }
  return problems;
}

/** What a screen reader says: one line for the banner, then one per screenshot. */
export function findDescriptionProblems() {
  return Object.keys(STORE_LOCALES).flatMap((language) => {
    const where = `store/${language}/google/picture_descriptions.txt`;
    const file = join(ROOT, where);
    const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
    const expected = SCREENS.length + 1;
    if (lines.length !== expected) return [`${where}: ${lines.length} lines, expected ${expected}`];
    return lines.flatMap((line, i) =>
      line.trim() && line.length <= MAX_DESCRIPTION
        ? []
        : [`${where}:${i + 1}: ${line.length} characters, allowed are 1 to ${MAX_DESCRIPTION}`],
    );
  });
}

/** Pictures can only be added to a language that has its texts. Stops before anything is sent. */
function requireTexts(store, known, commit) {
  const missing = Object.values(STORE_LOCALES)
    .flatMap((locales) => locales[store])
    .filter((locale) => !known.has(locale));
  if (!missing.length) return;
  const message = `Send the texts first (pnpm store:texts ${store}) for ${missing.join(', ')}`;
  if (commit) throw new Error(message);
  console.log(message);
}

export async function placeGooglePictures(edits, target, { folder, commit, aiGenerated }) {
  const { data } = await edits.listings.list(target);
  const known = new Set((data.listings ?? []).map((listing) => listing.language));
  requireTexts('google', known, commit);
  let changes = 0;
  for (const [language, { google: locales }] of Object.entries(STORE_LOCALES)) {
    const { google, banner } = listPictures(folder, language);
    for (const locale of locales) {
      if (!known.has(locale)) continue;
      const groups = { featureGraphic: [banner], phoneScreenshots: google };
      for (const [imageType, pictures] of Object.entries(groups)) {
        const place = { ...target, language: locale, imageType };
        const live = (await edits.images.list(place)).data.images ?? [];
        const same =
          live.map((image) => image.sha256).join() ===
          pictures.map((picture) => picture.sha256).join();
        console.log(`${locale} ${imageType}: ${same ? 'no change' : `${pictures.length} new`}`);
        if (same) continue;
        changes += 1;
        if (!commit) continue;
        const isAi = aiGenerated.includes(
          imageType === 'featureGraphic' ? 'banner' : 'screenshots',
        );
        await edits.images.deleteall(place);
        for (const picture of pictures) {
          await edits.images.upload({
            ...place,
            aiGeneratedState: isAi
              ? 'aiGeneratedStateAiGeneratedDeveloperAttested'
              : 'aiGeneratedStateNotAiGenerated',
            media: { mimeType: 'image/png', body: Readable.from([picture.data]) },
          });
        }
      }
    }
  }
  return changes;
}

const ref = (type, id) => ({ data: { type, id } });

/** Apple names the group of the largest iPhone in its reference data and asks not to hard-code it. */
async function findLargestIphoneGroup(request) {
  const [{ attributes }] = (await request('appAssetLibraryRefData')).data;
  const [width, height] = SIZES.apple;
  const spec = attributes.imageSpecs.find(
    ({ dimensions }) => dimensions.minWidth === width && dimensions.minHeight === height,
  );
  const largest = attributes.placementProfileGroups
    .filter(
      (group) =>
        group.platform === 'IPHONE_APP_STORE' &&
        group.displayClassId === 'IPHONE_DYNAMIC_ISLAND_LARGE_DISPLAY',
    )
    .map((group) => group.placementProfileGroupId);
  const mapping = attributes.placementTypes
    .find((type) => type.placementTypeId === 'APP_SCREENSHOT')
    ?.specMappings.find(
      (entry) => largest.includes(entry.placementGroupId) && entry.specs.includes(spec?.specId),
    );
  if (!mapping) throw new Error(`Apple has no iPhone screenshot group for ${width}×${height}`);
  return mapping.placementGroupId;
}

/** Uploads a picture into the app's asset library, or finds it there from an earlier run. */
async function libraryImage(request, library, picture) {
  const referenceName = referenceOf(picture);
  const query = `filter[referenceName]=${encodeURIComponent(referenceName)}`;
  const found = (await request(`appAssetLibraries/${library}/images?${query}`)).data;
  const usable = found.find(
    (image) => !['AWAITING_UPLOAD', 'FAILED', 'ARCHIVED'].includes(image.attributes.state),
  );
  if (usable) return usable.id;
  const { data: image } = await request('appAssetLibraryImages', 'POST', {
    type: 'appAssetLibraryImages',
    attributes: {
      fileName: `${picture.name}.png`,
      fileSize: picture.data.length,
      category: 'APP_SCREENSHOTS_AND_PREVIEWS',
      referenceName,
    },
    relationships: { assetLibrary: ref('appAssetLibraries', library) },
  });
  for (const { method, url, offset, length, requestHeaders } of image.attributes.uploadOperations) {
    const response = await fetch(url, {
      method,
      headers: Object.fromEntries(requestHeaders.map(({ name, value }) => [name, value])),
      body: picture.data.subarray(offset, offset + length),
    });
    if (!response.ok) throw new Error(`Upload of ${picture.name}: ${response.status}`);
  }
  await request(`appAssetLibraryImages/${image.id}`, 'PATCH', {
    type: 'appAssetLibraryImages',
    id: image.id,
    attributes: { uploaded: true },
  });
  return image.id;
}

const referenceOf = (picture) => `${picture.name} ${picture.sha256.slice(0, 12)}`;

async function waitUntilProcessed(request, id, name) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const { state, stateDetails } = (await request(`appAssetLibraryImages/${id}`)).data.attributes;
    if (state === 'FAILED') throw new Error(`${name}: ${JSON.stringify(stateDetails)}`);
    if (!['AWAITING_UPLOAD', 'UPLOAD_COMPLETE'].includes(state)) return;
    await wait(3000);
  }
  throw new Error(`${name}: Apple is still processing it; run the command again later`);
}

export async function placeApplePictures(request, { app, appVersion, folder, commit }) {
  const group = await findLargestIphoneGroup(request);
  const library = (await request(`apps/${app.id}/assetLibrary`)).data.id;
  const localizations = new Map(
    (
      await request(`appStoreVersions/${appVersion.id}/appStoreVersionLocalizations?limit=200`)
    ).data.map((item) => [item.attributes.locale, item.id]),
  );
  requireTexts('apple', localizations, commit);
  for (const [language, { apple: locales }] of Object.entries(STORE_LOCALES)) {
    const pictures = listPictures(folder, language).apple;
    for (const locale of locales) {
      const localization = localizations.get(locale);
      if (!localization) continue;
      const query =
        'filter[placementType]=APP_SCREENSHOT&sort=placementGroupPosition&include=image&limit=200';
      const placed = await request(
        `appStoreVersionLocalizations/${localization}/placements?${query}`,
      );
      const names = new Map(
        (placed.included ?? []).map((image) => [image.id, image.attributes.referenceName]),
      );
      const live = placed.data.map((placement) => {
        const name = names.get(placement.relationships.image.data.id);
        return `${placement.attributes.placementGroup} ${name}`;
      });
      const wanted = pictures.map((picture) => `${group} ${referenceOf(picture)}`);
      const same = live.join('\n') === wanted.join('\n');
      const change = `${pictures.length} new, ${live.length} removed`;
      console.log(`${locale}: ${same ? 'no change' : change}`);
      if (same || !commit) continue;

      const uploaded = new Map();
      for (const picture of pictures) {
        uploaded.set(await libraryImage(request, library, picture), picture.name);
      }
      for (const [id, name] of uploaded) await waitUntilProcessed(request, id, name);
      // Pictures for smaller iPhones go too, or those phones would keep showing the old ones.
      for (const { id } of placed.data) {
        await request(`appAssetLibraryPlacements/${id}`, 'DELETE');
      }
      const page = ref('appStoreVersionLocalizations', localization);
      const order = [];
      for (const id of uploaded.keys()) {
        const { data } = await request('appAssetLibraryPlacements', 'POST', {
          type: 'appAssetLibraryPlacements',
          attributes: { placementType: 'APP_SCREENSHOT', placementGroup: group },
          relationships: {
            image: ref('appAssetLibraryImages', id),
            appStoreVersionLocalization: page,
          },
        });
        order.push({ type: data.type, id: data.id });
      }
      await request('appAssetLibraryPlacementOrderingRequests', 'POST', {
        type: 'appAssetLibraryPlacementOrderingRequests',
        attributes: { placementGroup: group },
        relationships: { orderedPlacements: { data: order }, appStoreVersionLocalization: page },
      });
    }
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const commit = args.includes('--commit');
  const folder = resolve(option('--from') ?? join(ROOT, 'dist', 'store-pictures'));
  const problems = [...findPictureProblems(folder), ...findDescriptionProblems()];
  if (problems.length) throw new Error(problems.join('\n'));
  if (command === 'check') console.log('All store pictures are there and fit both stores.');
  else if (command === 'google') {
    const answer = option('--ai-generated');
    const aiGenerated = answer === 'none' ? [] : (answer?.split(',') ?? []);
    const valid = aiGenerated.every((kind) => ['banner', 'screenshots'].includes(kind));
    if (!valid || (commit && !answer)) {
      throw new Error(
        'Google asks which pictures were made with AI: --ai-generated none, banner, screenshots or banner,screenshots',
      );
    }
    await withPlayEdit(commit, (edits, target) =>
      placeGooglePictures(edits, target, { folder, commit, aiGenerated }),
    );
  } else if (command === 'apple') {
    const request = connectApple();
    const found = await findAppleVersion(request, option('--version'));
    await placeApplePictures(request, { ...found, folder, commit });
  } else throw new Error('Use check, google or apple');
  if (!commit && command !== 'check') console.log('\nNothing was sent. Add --commit to send it.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
