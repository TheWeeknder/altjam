# Contributing to playapp

Thanks for your interest! Bug reports, ideas and pull requests are all welcome.

## Run it

You need Windows 10 or 11 and Node.js 22. You don't need Spotify.

```
git clone https://github.com/TheWeeknder/playapp.git
cd playapp
npm install
npm start
```

This starts playapp in **mock mode**: it really detects your apps and switches between sample playlists, but nothing plays. The terminal shows what would have played. The window opens by itself the first time; after that, click the playapp icon in the tray.

To work on the Spotify side, see [With your own Spotify](README.md#with-your-own-spotify).

## Find your way around

| Folder | What's in it |
| --- | --- |
| `src/main/core` | The switching logic: pure functions, no clock, no Electron |
| `src/main/music` | Spotify and the mock provider, behind one interface |
| `src/main` | Focus detection, database, tray, notifications and the window's requests (IPC) |
| `src/renderer` | The window: plain TypeScript, no framework |
| `src/shared` | Types and texts that both sides use |
| `tests` | Vitest tests |
| `spikes` | Early experiments, kept as they were. Please leave them alone |

The [design doc](docs/design-doc.md) lists every decision and the reason for it. It's the fastest way to find out why something works the way it does.

## Make a change

1. For anything bigger than a small fix, open an issue first, so we can agree on the idea.
2. Create a branch and make your change. Keep it small and about one thing.
3. Add or update tests. The window's logic lives in `src/renderer/model.ts`, so it can be tested without a browser.
4. For a new feature or a change in behaviour, add a row to the design doc.
5. Run the checks:

   ```
   npm run typecheck
   npm run lint
   npm test
   ```

6. Open a pull request. GitHub runs the same checks.

Commit messages start with `feat:`, `fix:`, `docs:`, `build:` or `style:`.

A few rules keep the project simple:

- **Dependencies:** please ask before you add one.
- **Database:** never edit a migration that has shipped; add a new one.
- **The window:** it must work with only the keyboard, every control needs a name for screen readers, and text needs a contrast of at least 4.5:1 on the default Balanced glass, over a white window too.

## Keep it private

playapp sees which apps people use, so privacy comes first:

- Never store or log window titles, tokens, email addresses, or song and artist names.
- Never commit `.env`, tokens or a database.
- Use made-up data in screenshots and tests.

## Report a bug

Open an issue and say what you did, what you expected and what happened, with your Windows version. The log, `%APPDATA%\playapp\playapp.log`, often helps. It lists the apps you switched to, so read it before you share it.

By contributing, you agree that your work is shared under the [MIT licence](LICENSE).
