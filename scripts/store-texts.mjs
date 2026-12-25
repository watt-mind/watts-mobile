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

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  connectApple,
  findAppleVersion,
  only,
  ROOT,
  STORE_LOCALES,
  withPlayEdit,
} from './store-api.mjs';

const STORE_DIR = join(ROOT, 'store');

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
  await withPlayEdit(commit, async (edits, target) => {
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
    return changes;
  });
}

async function updateApple(version, commit) {
  const connection = connectApple();
  const request = async (...call) => (await connection(...call)).data;
  const { app, appVersion } = await findAppleVersion(connection, version);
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
