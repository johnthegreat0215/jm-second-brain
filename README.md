# JM Second Brain

Notes, tasks, daily tasks, habits and a calendar (year, month and week views), organised with Tiago Forte's PARA and CODE methods. It is one web app that installs on iPhone, Android, Mac and Windows, and works offline.

| Step | Where it happens |
| --- | --- |
| **Capture** | The yellow box on Today, the + button, or Cmd/Ctrl+K. Android can also share into it from other apps. |
| **Organize** | Inbox: file each idea into a Project, Area or Resource, or make it a task. |
| **Distill** | In a note: bold the best lines, highlight the best of those, then sum it up in a sentence. Switch between Everything, Bold and Highlights. |
| **Express** | In a project: "Combine key points" builds a draft from your bold lines, highlights and summaries. |

## Try it on this Mac

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Run that in this folder, then open http://localhost:8765. What you save there stays at that address. Use Settings > Backup to move it to the real one.

## 1. Put it online

Phones need an `https://` address to install the app and use it offline. Any static host works. With GitHub Pages:

1. Create a repository and push this folder to it.
2. In the repository, open Settings > Pages, choose "Deploy from a branch", then `main` and `/ (root)`.
3. Your address will look like `https://YOUR-NAME.github.io/REPOSITORY/`.

The app's code is public there. Your notes are not: they live on your devices and in your own Drive.

## 2. Connect Google Drive (once)

This turns on sync between devices and direct file uploads. Without it you can still paste Drive links.

1. Go to https://console.cloud.google.com and create a project.
2. Under "APIs & Services", open the Library and enable **Google Drive API**.
3. Set up the OAuth consent screen (Google Auth Platform): choose External, fill in the app name and your email, and add the scope `.../auth/drive.file`.
4. Publish the app, or add your own Google account as a test user.
5. Under Clients, create an OAuth client of type **Web application**. In "Authorized redirect URIs", add the exact address shown in the app under Settings > Google Drive, including the final `/`. Add one for each address you use.
6. Copy the Client ID (not a secret) into `js/config.js`, raise `VERSION` in `sw.js`, and upload again.
7. On each device, open Settings > Connect Google Drive.

The app can only see Drive files it created. They are in a folder called "JM Second Brain".

Without the online service below, Google sign-in lasts about an hour. After that the status reads "Tap to sync". Your changes are still saved on the device and go up at the next sync.

## Always connected (optional online service)

`service/` is a small Cloudflare Worker on the free plan. It keeps Drive signed in and rings reminders when the app is closed. The app works without it: leave `SERVICE_URL` in `js/config.js` empty.

**What it stores:** one Google key, encrypted; a fingerprint of each signed-in device; the times to ring; and each device's push address. It is never sent notes, tasks or their names. A ring arrives empty, and the device looks up what it was for. The first Google account to sign in becomes the only one it accepts. Disconnecting the last device erases everything.

Setting it up, once:

1. In Google Cloud, under Google Auth Platform > Audience, set the app to **In production**. While it is in Testing, Google ends every sign-in after 7 days.
2. Under Clients, open the web client and add a **client secret**. Keep it private: it goes into Cloudflare only.
3. In `service/`: `npx wrangler deploy`, then `npx wrangler secret put GOOGLE_CLIENT_SECRET` and paste the secret when asked.
4. Put the address it prints, ending in `/`, in `SERVICE_URL` in `js/config.js` and under `connect-src` in `index.html`. Raise `VERSION` in `sw.js` and publish.
5. On each device: Settings > Stay signed in, then Turn on reminders. On iPhone the app must be on the Home Screen first.

Reminders are worked out 60 days ahead, so open the app at least once in that time. Changes made on one device change the ringing after it syncs.

## 3. Install it

- **iPhone, iPad:** open the address in Safari, tap Share, then Add to Home Screen.
- **Android:** open it in Chrome, then use the menu > Install app.
- **Mac, Windows:** use the install icon in the Chrome or Edge address bar. In Safari on Mac, choose File > Add to Dock.

Install first, then connect Drive inside the installed app. On iPhone, the installed app and Safari keep separate data.

## Saving from the web

- **Computer:** drag **Save to Second Brain** from Settings to the bookmarks bar. Select text on any page and click it.
- **Android:** install the app, then Share > Second Brain. Pictures, PDFs and other files work too.
- **iPhone:** copy the link, then + > **Save a web page** > **Paste**. Apple doesn't let web apps into the share menu.

Nothing is kept until you press Save. Tracking codes are removed from links, and a page you saved before is recognised. The page itself isn't downloaded: you keep the link, the title and the text you selected. Reading what was shared is in `js/clip.js`.

## Reading list

Tick **Put on the reading list** when saving a page. From a computer, the browser button also brings the article's text, so it can be read and highlighted in the app, offline too. Elsewhere only the link is saved, and the text can be pasted in. Highlights go into the note, so they come back under Worth rereading. The text is kept as a file in the Attachments folder in Drive. Code: `js/reading.js`.

## Worth rereading

Today offers up to five highlights or summaries from your notes. **Got it** brings one back after 7 days, then 16, 35, 80, 180 and 365. **Show sooner** brings it back in 3 days and starts over. The page also shows notes from this day a month, six months and whole years ago. The rules are in `js/resurface.js`.

## Everyday speed

- **Dates in words:** "pay rent friday", "call Ana in 2 days", "gym every mon and wed", "send report on 15 march". They count at the start or end of a task, and the app shows what it understood before you add it. End with ` !` to put a task in the top three.
- **Repeating tasks:** tap a task > Repeats. Ticking it makes the next one. Missed turns don't pile up.
- **Steps:** a checklist inside a task. **Top three:** the star; they lead the Today page until done.
- **Templates:** an empty note offers Meeting, Book, Project kickoff, Decision and any you save yourself. **Journal**, on Today, is one note a day.

Reading dates and working out repeats is in `js/when.js`; the built-in templates are in `js/templates.js`.

## Connected notes

- **Links:** type `[[` in a note and pick a note, project, area or resource. The other end lists it under "Linked from". A name that doesn't exist yet becomes a new note when you tap it. Renaming something keeps its links working.
- **Tags:** type `#word` in a note or a task. Search lists every tag.
- **Photos:** use the Photo button, paste, or drop a picture. Large ones are made smaller. They are kept on the device and in your Drive folder.
- **Reviews:** weekly, monthly and yearly. The monthly and yearly ones count what you did and start a note to reflect in.

The code for this is in `js/brain.js`.

## Scanning

Quick capture > **Scan a document**, or **Scan to PDF** under any note or project. Take or choose photos of the pages; the app finds the edges, straightens each page, removes shadows and saves one PDF. It works offline, and the PDF goes to the Attachments folder in Drive at the next sync. The text in a scan is a picture, so the app's own search doesn't read it.

The screen is `js/scan.js`; page finding, straightening and PDF writing are in `js/scan-page.js`.

## Year planner

Calendar opens to a wall planner based on the one in Beaverks. Pinch or scroll to zoom and move; tap a month's name to zoom to it.

- **Plan:** drag across days to add an event. Move: drag an event (on a phone, press and hold it first).
- **Draw, Note, Erase:** pens, sticky notes you can drag and resize, and an eraser that leaves events alone.
- **Undo:** the buttons, Cmd/Ctrl+Z, or while drawing, a two-finger tap (three fingers to redo).
- **Holidays** are Philippine ones, kept by year in `js/planner/holidays.js`. Add a year there once it is proclaimed.

## Good to know

- If the same note is edited on two devices before they sync, both versions are kept.
- Files added offline upload at the next sync. Other devices open them from Drive, which needs a connection.
- Without Drive, clearing the browser's data deletes your notes. Download a backup now and then.

## Changing the app

There is no build step. After editing any file, raise `VERSION` in `sw.js` so installed copies update. Run the tests with `node --test tests/*.mjs`. The ones in `tests/browser/` drive a real Chrome: `node tests/browser/basics.mjs "$PWD" "<path to Chrome>"`. Set `OUT` to choose where pictures go; `service.mjs` also needs `WRANGLER`, the path to `wrangler.js`. Run at most four at a time.
