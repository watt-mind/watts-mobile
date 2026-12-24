# Store pages

The texts of the App Store and Google Play pages, one folder per app language. Change a text here, not in App Store Connect or Play Console, or the next upload overwrites it.

- `store/<language>/apple/`: name, subtitle, promotional text, description, keywords
- `store/<language>/google/`: title, short description, full description

`en` is the source. When you change it, change the other nine languages too. Use the words of the app (`src/i18n/locales`) and the form of address and terms in the [web app's glossary](https://github.com/watt-mind/coach/blob/develop/docs/04-guides/translation-terms.md).

Spanish also fills Apple's Spanish (Mexico), which serves Latin America, and Google's `es-419` and `es-US`. French also fills Canada. The full list is `STORE_LOCALES` in `scripts/store-texts.mjs`.

## Rules

- `pnpm store:texts check` checks that every text exists and fits. The test suite runs it.
- Apple counts keywords in bytes, so a Russian letter costs two and a Japanese or Chinese character three. Separate keywords with a comma and no space, and leave out words from the name and subtitle, which Apple searches anyway.
- No prices, no plan names and no medical claims. Keep the lines about Google Gemini and about not being a medical device in every language.

## Upload

Without `--commit`, both commands only show which fields would change.

```sh
pnpm store:texts google
ASC_KEY_ID=… ASC_ISSUER_ID=… pnpm store:texts apple --version <version>
```

Google shows the new texts after its review, whichever app version is live. Apple needs a version that can still be edited, and shows the texts when that version is released. Send a new language only once the app itself has it.

Screenshots are not part of this: languages without their own show the English ones.
