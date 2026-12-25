/**
 * Connections to App Store Connect and Google Play, shared by store-texts.mjs
 * and store-pictures.mjs.
 */

import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const APP_ID = 'com.coachwatts.app';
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

/**
 * Runs `change` inside one Google Play edit, which holds everything back until it is committed.
 * `change` returns how much it changed.
 */
export async function withPlayEdit(commit, change) {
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
    const changes = await change(edits, target);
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

/** Returns a function that calls the App Store Connect API and answers with the whole body. */
export function connectApple() {
  const token = appleToken();
  return async (path, method = 'GET', data) => {
    const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data && JSON.stringify({ data }),
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : {};
    if (!response.ok) {
      const details = body.errors?.map((error) => error.detail ?? error.title).join('; ');
      throw new Error(`${method} ${path}: ${response.status} ${details}`);
    }
    return body;
  };
}

export function only(items, what) {
  if (items.length !== 1) throw new Error(`Expected one ${what}, found ${items.length}`);
  return items[0];
}

/** The app and the version that is being prepared. */
export async function findAppleVersion(request, version) {
  if (!version) throw new Error('Name the app version, for example --version 0.1.2');
  const app = only((await request(`apps?filter[bundleId]=${APP_ID}`)).data, 'app');
  const query = `filter[versionString]=${encodeURIComponent(version)}&filter[platform]=IOS`;
  const versions = (await request(`apps/${app.id}/appStoreVersions?${query}`)).data;
  return { app, appVersion: only(versions, `version ${version}`) };
}
