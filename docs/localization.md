# Languages

The app speaks the languages of the web app: English, German, Spanish, French, Hungarian, Italian, Japanese, Dutch, Russian and Chinese (simplified). It follows the phone, and people can choose another language in **More → Settings → Language**, or in the phone's own settings for the app.

The language of the coach's answers is a different setting. It belongs to the account (`language` in `/api/profile`) and is on the same screen.

## Add or change a text

Write the English text in the code. It is the key of the translations:

| Case | Code |
|------|------|
| A text | `t('Sign out')` |
| With a value | `t('Remove {name}', { name })` |
| With a count | `tn(count, '{count} week', '{count} weeks')` |
| One English word with two meanings | `tc('button', 'Start')`, key `Start##button` |
| A sentence with links or bold words | `tRich('Read the <terms>Terms</terms>.', { terms: … })` |
| A word that comes from data | `tTerm(sport)`, listed in `src/i18n/knownTerms.ts` |
| A date or a time | `date.toLocaleDateString(dateLocale(), …)` |

Rules:

- Pass literal texts, so that the check finds them. Write whole sentences: don't join translated pieces.
- Never translate a value that the app stores, compares or sends to the server. Translate where it is shown.
- Pass a number to `t()` as a number, which gets the decimal sign of the language. A text is shown as it is, so format a number before with `localizeDecimal(value.toFixed(1))` or `toLocaleString(dateLocale())`.
- Add the text to all nine files in `src/i18n/locales/`. A plural has the forms `one`, `few`, `many` and `other`, as far as the language needs them.
- Use the words and the form of address of the web app: `docs/04-guides/translation-terms.md` in the coach repo.

`src/i18n/__tests__/catalog.test.ts` fails when a translation is missing, unused, or has other placeholders than the English text.

The language is fixed while the app runs, so `t()` also works in constants outside components. A change of language restarts the JavaScript.

## Texts of the system

The permission questions of iOS and the Home Screen quick action are in `src/i18n/native/<language>.json`. `app.json` lists these files under `locales`, and the languages in the `expo-localization` plugin. Changes to them need `expo prebuild` and a new binary.

## Add a language

1. Add it to the web app first.
2. Add it to `APP_LOCALES`, `LOCALE_NAMES` and `pluralForm` in `src/i18n/locales.ts`, and to `LOADERS` in `src/i18n/index.ts`.
3. Add its files in `src/i18n/locales/` and `src/i18n/native/`, and both entries in `app.json`.
