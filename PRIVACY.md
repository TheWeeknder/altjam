# AltJam privacy policy

Last changed: 1 January 2027

This policy covers AltJam, the Windows app from [github.com/TheWeeknder/altjam](https://github.com/TheWeeknder/altjam). Your use of AltJam is subject to it.

**In short:** everything AltJam knows stays on your PC. There is no AltJam server, and the maker of AltJam receives nothing about you.

## What AltJam keeps on your PC

In the folder `%APPDATA%\altjam`:

- **Your setup:** your profiles, the program names of the apps in them, the name and link of each profile's playlist, your ignore list and your settings.
- **Your Spotify app's Client ID.**
- **Your Spotify sign-in:** the access keys (tokens) Spotify gives AltJam, encrypted by Windows. AltJam never sees your Spotify password.
- **A log file,** `altjam.log`: the program names of the apps you switch to, with the time, and technical messages. It never contains window titles, song names or your sign-in.

## What AltJam uses but doesn't keep

- **From Spotify:** your playlists and their covers, your devices, and what is playing now. AltJam uses this to show and switch your music. It's in memory only, and gone when you quit.
- **From Windows:** which app is in front and which apps are running. Window titles are checked only to recognise Windows' own screens, such as Alt-Tab, and are never stored.

If notifications are on, Windows shows your playlist and profile names in them, and may keep them in its notification centre.

## Who gets information

- **Spotify.** AltJam talks directly to Spotify, with your own Spotify app, to sign you in, read your playlists and control playback. Spotify's own [privacy policy](https://www.spotify.com/legal/privacy-policy/) covers what it does with that.
- **Nobody else.** AltJam has no ads, no analytics and no crash reports, and it doesn't sell or share anything.

AltJam opens some links, such as the Spotify dashboard, in your browser. Those websites have their own policies. Downloads come from GitHub, which has its own policy too.

## Cookies

AltJam uses no cookies and lets nobody else set any, so there is nothing to manage. You sign in to Spotify in your own browser, where Spotify may use cookies. You can manage those in your browser's settings.

## Your choices

- **Disconnect Spotify:** in AltJam, go to **Settings → Spotify account → Sign out**. That deletes the sign-in from your PC at once. To also end AltJam's access on Spotify's side, remove your app from the apps listed in your account settings at spotify.com.
- **Delete everything:** uninstall AltJam, then delete the folder `%APPDATA%\altjam`. Uninstalling alone keeps the folder, in case you reinstall.

## Questions and changes

Ask questions in a [GitHub issue](https://github.com/TheWeeknder/altjam/issues). Issues are public, so leave out anything private. If this policy changes, the new version appears on this page, with its date.
