# Installing AltJam

AltJam starts the right Spotify playlist for what you're doing. You make a **profile** (for example "Focus"), add the apps you use for it, and pick a playlist. When you switch to one of those apps, its playlist starts by itself.

## Before you start

You need:

- a Windows 10 or 11 PC;
- **Spotify Premium** (without it, AltJam can't start music);
- the **Spotify desktop app**, installed and signed in;
- about five minutes to make your own Spotify app (step 3). You do this once.

AltJam is free. Everything it knows stays on your PC: please read the [privacy policy](../PRIVACY.md) before you install it.

## Get started in 6 steps

### 1. Install

Go to the [latest release](https://github.com/TheWeeknder/altjam/releases/latest) and download `AltJam-Setup-<version>.exe`, under **Assets**.

Your browser may warn that the file "isn't commonly downloaded". That's normal for a small new app. In the downloads list, choose **⋯ → Keep** (in Chrome: **Keep**).

Run the file. If Windows says **"Windows protected your PC"**, click **More info**, then **Run anyway**. Windows shows this because the installer isn't signed. Only do this with a file from the AltJam page on GitHub. If you want to check the file, the release page also has its SHA-256 checksum.

AltJam installs for your account only (no admin rights needed) and starts. It adds an AltJam icon to your desktop and the Start menu.

### 2. Find AltJam

AltJam lives in the tray, next to the clock at the bottom right. Look for the violet icon. If you don't see it, click the **^** arrow. **Click the icon** to open AltJam.

![The AltJam icon in the tray](images/tray-icon.png)

The first time, the window opens by itself with five steps to do. Each step gets a ✓ when it's done.

### 3. Connect your own Spotify app

Spotify limits how many people can share one app, so you make your own. It's only a form, with nothing to program. AltJam shows these steps too:

![How to connect your own Spotify app](images/client-id.png)

1. Click **Open Spotify dashboard** and sign in with the Spotify account you play music with. Click **Create app**.
2. Type any **App name**, such as "My AltJam" (don't use the word Spotify), and any **App description**.
3. In AltJam, click **Copy** next to `http://127.0.0.1:8888/callback`. On Spotify's page, paste it into **Redirect URI** and click **Add**.
4. Tick the box to agree to Spotify's terms, and click **Save**.
5. Copy the **Client ID** from the page that opens, paste it into AltJam and click **Agree and save**. You don't need the client secret: never share it.

### 4. Sign in to Spotify

Click **Sign in to Spotify**. Your browser opens. Click **Agree**, then come back to AltJam.

![Get started, with the first step done](images/setup-steps.png)

If Spotify shows an error instead, such as "INVALID_CLIENT", go back to AltJam and click **Cancel**. Then see [If something goes wrong](#if-something-goes-wrong).

### 5. Make a profile and add apps

Click **New profile**, type a name such as "Focus", and click **Create**. The new profile opens.

![The New profile box](images/new-profile.png)

Click **Add apps**, then **Add** next to each app you use for it, then **Done**:

- **Recently focused** shows apps you've just used. If yours isn't there, click **Done**, switch to it for a moment, then click **Add apps** again.
- **Show running apps** shows apps that are open now. Use **Reload** after you open another one.

![Adding apps to a profile](images/add-app.png)

### 6. Pick a playlist

Click **Choose a playlist**, then **Use** next to the one you want (or paste a Spotify playlist link).

![Choosing a playlist](images/choose-playlist.png)

**Try it:** keep Spotify open and switch to one of the profile's apps. After about 5 seconds, its playlist starts.

## Everyday use

**Now playing.** Click the tray icon to see the song that's playing, with play/pause, skip and volume. On the other pages, a small player sits at the bottom left. A green bar next to a profile means its playlist is on.

![The Now playing page](images/now-playing.png)

**Switching.** AltJam waits about 5 seconds before it changes the playlist, so a quick click on another app doesn't change the music. Going to the desktop cancels a switch that hasn't happened yet.

**Going back.** When you return to an app, its playlist goes on where you left it, at the same song. After you close Spotify or AltJam, it starts from the beginning.

**Calls and videos.** Make a profile for them, such as "Calls", add the apps (for example Teams or Zoom), and tick **Pause the music instead** in its Playlist box. The music pauses while one of those apps is in front, and starts again when you go to an app with a playlist. To use an app with a playlist during the call without starting its music, first choose **Keep current music** → **Until I turn it off**. After the call, click **Let AltJam switch again**.

**Playing something else yourself.** If you pause the music or pick something else in Spotify, AltJam leaves it alone for 1 minute, and the card at the bottom left turns amber. After that, it plays your app's playlist again. Click **Resume switching** if you don't want to wait, or use **Keep current music** (below) to keep yours for longer. You can also set a longer pause in **Settings**; it counts right away.

![Switching paused, with Resume switching](images/switching-paused.png)

**Keep current music.** Reading or researching? At the bottom left (or in the tray menu), choose how long AltJam should keep the current music: 30 minutes, 1 hour, 2 hours, or until you turn it off.

**Notifications.** AltJam shows a pop-up when it changes the playlist, when it can't, and when it pauses or resumes switching. Click one to open AltJam.

![An AltJam notification](images/notification.png)

**Settings** (bottom left) is where you can:

- sign out of Spotify, or change your Client ID;
- start AltJam with Windows;
- turn notifications off;
- make the text and buttons larger;
- choose how see-through the window is;
- change the waits.

![Settings](images/settings.png)

**Using the keyboard.** Tab moves through the window, Enter or Space presses a button, and Esc closes a list or a name field.

**Which device plays.** If Spotify is already playing on another device, such as your phone, AltJam changes the playlist there. Otherwise it plays on this PC.

## If something goes wrong

The first line of the tray menu (right-click the icon) shows what AltJam is doing.

| You see | What to do |
|---|---|
| Spotify shows an error about the client while you sign in | The Client ID isn't right. In AltJam, click **Cancel**, then **Change Client ID**, and paste it again. |
| Spotify shows an error about the redirect URI | Open your app in the Spotify dashboard, edit its details and check the Redirect URI. It must be exactly `http://127.0.0.1:8888/callback`. Click **Add**, then **Save**. |
| "Account not allowlisted" or "Account not allowed yet" | You signed in with another Spotify account than the one that made the Client ID. Sign in with that one, or add this account under **User Management** in the Spotify dashboard. |
| "Spotify not open" | Open the Spotify desktop app on this PC. If you stay in your app, AltJam tries again by itself for about 8 minutes. After that, switch to the app again. |
| "Premium required" | Starting music needs Spotify Premium. |
| "Signed out" | Sign in again in **Settings**. Spotify asks about every 6 months. |
| "Quiet: …" | An app from a profile that pauses the music is in front, or was the last one. Go to an app with a playlist, or press play. |
| "Paused by you" | You changed the music yourself. Wait 1 minute, or click **Resume switching**. |
| The music doesn't change | Check the app is in a profile, the profile isn't marked "inactive", and **Keep current music** is off. |

If you need help, open an [issue on GitHub](https://github.com/TheWeeknder/altjam/issues). The log file often helps: type `%APPDATA%\altjam` into File Explorer's address bar and open `altjam.log`. It lists the apps you switch to, but never window titles or your Spotify sign-in. Issues are public, so read it before you share it.

## Updating

AltJam doesn't update itself. Download the new version from the [latest release](https://github.com/TheWeeknder/altjam/releases/latest) and run it. Your profiles and sign-in are kept.

**From 0.7.0 or older:** AltJam now needs your own Client ID. Click **Connect Spotify**, follow step 3 above and sign in again. Your profiles and settings are kept.

**From playapp:** AltJam is playapp's new name. The installer replaces playapp, and AltJam takes over your profiles, sign-in and settings the first time it starts. If you pinned playapp to the taskbar, pin AltJam instead.

## Uninstalling

Go to **Windows Settings → Apps → Installed apps → AltJam → Uninstall**.

- **Your profiles and sign-in stay** in `%APPDATA%\altjam`, in case you reinstall. Delete that folder to remove them.
- **To remove AltJam's access to your Spotify account,** remove it from the apps listed in your account settings at spotify.com.
