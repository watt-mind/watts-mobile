# Store pages

The texts and pictures of the App Store and Google Play pages, one folder per app language. Change a text here, not in App Store Connect or Play Console, or the next upload overwrites it.

- `store/<language>/apple/`: name, subtitle, promotional text, description, keywords
- `store/<language>/google/`: title, short description, full description, picture descriptions

`en` is the source. When you change it, change the other nine languages too. Use the words of the app (`src/i18n/locales`) and the form of address and terms in the [web app's glossary](https://github.com/watt-mind/coach/blob/develop/docs/04-guides/translation-terms.md).

Spanish also fills Apple's Spanish (Mexico), which serves Latin America, and Google's `es-419` and `es-US`. French also fills Canada. The full list is `STORE_LOCALES` in `scripts/store-texts.mjs`.

## Rules

- `pnpm store:texts check` checks that every text exists and fits. The test suite runs it.
- Apple counts keywords in bytes, so a Russian letter costs two and a Japanese or Chinese character three. Separate keywords with a comma and no space, and leave out words from the name and subtitle, which Apple searches anyway.
- No prices, no plan names and no medical claims. Keep the lines about Google Gemini and Microsoft Azure OpenAI and about not being a medical device in every language.

## Upload

Without `--commit`, both commands only show which fields would change.

```sh
pnpm store:texts google
ASC_KEY_ID=… ASC_ISSUER_ID=… pnpm store:texts apple --version <version>
```

Google shows the new texts after its review, whichever app version is live. Apple needs a version that can still be edited, and shows the texts when that version is released. Send a new language only once the app itself has it.

Send the texts before the pictures: a store accepts pictures only for a language that has its texts.

## Pictures

Each language has the same six screens (`today`, `coach`, `plan`, `workout`, `fuel`, `activity`) with a translated headline, and a banner for Google. They show the app in that language with made-up data. The files are too large for this repository. They go into `dist/store-pictures/`, or name another folder with `--from`:

| Folder    | File                             | Size      |
| --------- | -------------------------------- | --------- |
| `apple/`  | `<language>-<1 to 6>-<name>.png` | 1320×2868 |
| `google/` | `<language>-<1 to 6>-<name>.png` | 1080×1920 |
| `banner/` | `<language>-banner.png`          | 1024×500  |

`pnpm store:pictures check` checks that every file exists and that both stores accept it. As with the texts, nothing is sent without `--commit`:

```sh
pnpm store:pictures google
pnpm store:pictures google --ai-generated banner --commit
ASC_KEY_ID=… ASC_ISSUER_ID=… pnpm store:pictures apple --version <version>
```

- Both commands replace all phone screenshots of a language, including Apple's older sets for smaller iPhones.
- Google asks which pictures were made with AI. That is the owner's statement, so the command needs `--ai-generated` with `none`, `banner`, `screenshots` or `banner,screenshots`.
- `picture_descriptions.txt` is what a screen reader says: the banner first, then the six screenshots, at most 140 characters each. Google's API doesn't take them, so type them into Play Console.
- Take the pictures again when the look of the app or the wording on these screens changes. No prices, rankings, awards or calls to action in a headline.
