#!/usr/bin/env node
/**
 * The texts of the App Store and Google Play pages, in every app language.
 * Source: store/<language>/{apple,google}/*.txt. See store/README.md.
 *
 *   node scripts/store-texts.mjs check
 *   node scripts/store-texts.mjs google                     # show what would change
 *   node scripts/store-texts.mjs google --commit            # send the texts to Google
 *   node scripts/store-texts.mjs apple --version 0.1.2      # show what would change
 *   node scripts/store-texts.mjs apple --version 0.1.2 --commit
 */

import { createPrivateKey, sign } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const STORE_DIR = join(ROOT, 'store');
const APP_ID = 'com.coachwatts.app';
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

/** Which store languages each app language fills. */
export const STORE_LOCALES = {
  en: { apple: ['en-US'], google: ['en-US'] },
  de: { apple: ['de-DE'], google: ['de-DE'] },
  es: { apple: ['es-ES', 'es-MX'], google: ['es-ES', 'es-419', 'es-US'] },
  fr: { apple: ['fr-FR', 'fr-CA'], google: ['fr-FR', 'fr-CA'] },
  hu: { apple: ['hu'], google: ['hu-HU'] },
  it: { apple: ['it'], google: ['it-IT'] },
  ja: { apple: ['ja'], google: ['ja-JP'] },
  nl: { apple: ['nl-NL'], google: ['nl-NL'] },
  ru: { apple: ['ru'], google: ['ru-RU'] },
  zh: { apple: ['zh-Hans'], google: ['zh-CN'] },
};

const characters = (text) => text.length;
const bytes = (text) => Buffer.byteLength(text, 'utf8');

/** Limits from App Store Connect Help and Play Console Help. Apple counts keywords in bytes. */
export const LIMITS = {
  apple: {
    name: [30, characters],
    subtitle: [30, characters],
    promotional_text: [170, characters],
    description: [4000, characters],
    keywords: [100, bytes],
  },
  google: {
    title: [30, characters],
    short_description: [80, characters],
    full_description: [4000, characters],
  },
};

export function readTexts(language, store) {
  return Object.fromEntries(
    Object.keys(LIMITS[store]).map((field) => {
      const file = join(STORE_DIR, language, store, `${field}.txt`);
      return [field, existsSync(file) ? readFileSync(file, 'utf8').trim() : ''];
    }),
  );
}

/** Returns one line per problem; an empty list means that both stores accept the texts. */
export function findProblems() {
  const problems = [];
  const folders = readdirSync(STORE_DIR, { withFileTypes: true }).filter((e) => e.isDirectory());
  for (const { name } of folders) {
    if (!STORE_LOCALES[name]) problems.push(`store/${name}: unknown language`);
  }
  for (const language of Object.keys(STORE_LOCALES)) {
    for (const store of Object.keys(LIMITS)) {
      const texts = readTexts(language, store);
      for (const [field, [limit, measure]] of Object.entries(LIMITS[store])) {
        const where = `store/${language}/${store}/${field}.txt`;
        const size = measure(texts[field]);
        if (size === 0) problems.push(`${where}: missing or empty`);
        if (size > limit) {
          const unit = measure === bytes ? 'bytes' : 'characters';
          problems.push(`${where}: ${size} ${unit}, the limit is ${limit}`);
        }
      }
      if (store === 'apple' && /,\s|\s,/.test(texts.keywords ?? '')) {
        problems.push(`store/${language}/apple/keywords.txt: spaces around commas waste bytes`);
      }
    }
  }
  return problems;
}

function reportChanges(locale, current, wanted) {
  const changed = Object.keys(wanted).filter((field) => (current?.[field] ?? '') !== wanted[field]);
  const state = current ? '' : ' (new language)';
  console.log(`${locale}${state}: ${changed.length ? changed.join(', ') : 'no change'}`);
  return changed.length > 0;
}

async function updateGoogle(commit) {
  const { google } = await import('googleapis');
  const keyFile = resolve(
    process.env.PLAY_SERVICE_ACCOUNT_PATH ??
      join(ROOT, 'credentials/android/play-service-account.json'),
  );
  const auth = new google.auth.GoogleAuth({ keyFile, scopes: [PLAY_SCOPE] });
  const { edits } = google.androidpublisher({ version: 'v3', auth });
  const { data: edit } = await edits.insert({ packageName: APP_ID });
  if (!edit.id) throw new Error('Google Play returned no edit id');
  const target = { packageName: APP_ID, editId: edit.id };
  let committed = false;
  try {
    const { data } = await edits.listings.list(target);
    const live = new Map((data.listings ?? []).map((listing) => [listing.language, listing]));
    let changes = 0;
    for (const [language, { google: locales }] of Object.entries(STORE_LOCALES)) {
      const texts = readTexts(language, 'google');
      const wanted = {
        title: texts.title,
        shortDescription: texts.short_description,
        fullDescription: texts.full_description,
      };
      for (const locale of locales) {
        if (!reportChanges(locale, live.get(locale), wanted)) continue;
        changes += 1;
        if (!commit) continue;
        await edits.listings.update({
          ...target,
          language: locale,
          requestBody: { ...live.get(locale), ...wanted, language: locale },
        });
      }
    }
    if (commit && changes) {
      await edits.commit(target);
      committed = true;
      console.log('Sent to Google Play.');
    }
  } finally {
    if (!committed) await edits.delete(target);
  }
}

function appleToken() {
  const kid = process.env.ASC_KEY_ID;
  const iss = process.env.ASC_ISSUER_ID;
  if (!kid || !iss) throw new Error('Set ASC_KEY_ID and ASC_ISSUER_ID');
  const keyPath =
    process.env.ASC_KEY_PATH ??
    join(homedir(), '.appstoreconnect', 'private_keys', `AuthKey_${kid}.p8`);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' };
  const unsigned = `${encode({ alg: 'ES256', kid, typ: 'JWT' })}.${encode(claims)}`;
  const key = createPrivateKey(readFileSync(keyPath, 'utf8'));
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${signature.toString('base64url')}`;
}

async function updateApple(version, commit) {
  if (!version) throw new Error('Name the app version, for example --version 0.1.2');
  const token = appleToken();
  const request = async (path, method = 'GET', data) => {
    const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data && JSON.stringify({ data }),
    });
    const body = await response.json();
    if (!response.ok) {
      const details = body.errors?.map((error) => error.detail).join('; ');
      throw new Error(`${method} ${path}: ${response.status} ${details}`);
    }
    return body.data;
  };
  const only = (items, what) => {
    if (items.length !== 1) throw new Error(`Expected one ${what}, found ${items.length}`);
    return items[0];
  };

  const app = only(await request(`apps?filter[bundleId]=${APP_ID}`), 'app');
  const versionQuery = `filter[versionString]=${encodeURIComponent(version)}&filter[platform]=IOS`;
  const appVersion = only(
    await request(`apps/${app.id}/appStoreVersions?${versionQuery}`),
    `version ${version}`,
  );
  // A live app has two of these: the public one and the one that can be edited.
  const appInfo = only(
    (await request(`apps/${app.id}/appInfos`)).filter(
      (info) =>
        !['READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_INFO'].includes(info.attributes.state),
    ),
    'editable app information',
  );

  // Texts are split over two resources; links are copied from English.
  const parts = [
    {
      type: 'appInfoLocalizations',
      parent: ['appInfo', 'appInfos', appInfo.id],
      link: ['privacyPolicyUrl'],
      pick: (texts) => ({ name: texts.name, subtitle: texts.subtitle }),
    },
    {
      type: 'appStoreVersionLocalizations',
      parent: ['appStoreVersion', 'appStoreVersions', appVersion.id],
      link: ['supportUrl', 'marketingUrl'],
      pick: (texts) => ({
        description: texts.description,
        keywords: texts.keywords,
        promotionalText: texts.promotional_text,
      }),
    },
  ];
  for (const { type, parent, link, pick } of parts) {
    const [relation, parentType, parentId] = parent;
    console.log(`\n${type}`);
    const load = async () => {
      const items = await request(`${parentType}/${parentId}/${type}?limit=200`);
      return new Map(items.map((item) => [item.attributes.locale, item]));
    };
    let live = await load();
    const english = live.get('en-US')?.attributes ?? {};
    const links = Object.fromEntries(link.map((name) => [name, english[name]]));
    for (const [language, { apple: locales }] of Object.entries(STORE_LOCALES)) {
      const wanted = { ...links, ...pick(readTexts(language, 'apple')) };
      for (const locale of locales) {
        if (!reportChanges(locale, live.get(locale)?.attributes, wanted) || !commit) continue;
        // Adding a language to one resource can make Apple add it to the other.
        if (!live.has(locale)) live = await load();
        const existing = live.get(locale);
        if (existing) {
          await request(`${type}/${existing.id}`, 'PATCH', {
            type,
            id: existing.id,
            attributes: wanted,
          });
        } else {
          await request(type, 'POST', {
            type,
            attributes: { ...wanted, locale },
            relationships: { [relation]: { data: { type: parentType, id: parentId } } },
          });
        }
      }
    }
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const commit = args.includes('--commit');
  const problems = findProblems();
  if (problems.length) throw new Error(problems.join('\n'));
  if (command === 'check') console.log('All store texts are complete and within the limits.');
  else if (command === 'google') await updateGoogle(commit);
  else if (command === 'apple') {
    const flag = args.indexOf('--version');
    await updateApple(flag < 0 ? undefined : args[flag + 1], commit);
  } else throw new Error('Use check, google or apple');
  if (!commit && command !== 'check') console.log('\nNothing was sent. Add --commit to send it.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
