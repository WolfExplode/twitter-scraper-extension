# Twitter Scraper for Obsidian

A browser extension that saves a Twitter/X account's posts, conversations, photos, videos and voice posts as Obsidian notes. Text is kept in its original language, also where X shows a translation.

It reads the data that X loads for the page, not the page's layout, and downloads the media itself. Nothing is sent anywhere.

## Install

1. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder. If it is there from before, click its reload button.
3. Reload any open X tabs. The panel is at the top right, and the toolbar button hides it.

Sign in to X first, as search doesn't work without.

## Use

Open an account's profile. The panel fills in the account, the date it joined and a folder name. Click **Start**.

It searches for `(from:account) until:… since:…` under Top, one month at a time from the newest, and scrolls each to its end. Top also gives the posts that the account replied to, which Latest leaves out. With **Open posts to get all replies**, it then opens each post that has more replies than were found.

- **Keep the tab visible.** X stops loading in a hidden tab, so the run waits until you are back. A window of its own works well.
- **Pause, close or restart** whenever you like. The run is kept, and **Resume** works in any X tab.
- **Save what's there** ends the run early and saves what it found.
- **If X asks to slow down**, it waits for as long as X says and goes on by itself.
- **Only this page** saves the page that is open: a post with its replies, a search, or a tab of a profile.

## What you get

```
Downloads/twitter/Name (@account)/
    @account 2025-01-01 to 2025-12-31.md
    attachments/
```

```
![[avatar_account_abc_200x200.jpg|18]]**@account** [Dec 08 2025 11:03 UTC](https://x.com/i/web/status/1)
Text of the post
![[Uh8iwW-Dw2JmvwBF.mp4|vid-20]]
	![[avatar_other_def_200x200.jpg|18]]**@other** [Dec 08 2025 11:15 UTC]
	A reply
```

Photos have their original size and videos the best quality there is. Voice posts are `voice_<post id>.m4a`. Links to YouTube are left out of the text.

## Only what is new

With **Only what I don't have yet**, a later run saves only new conversations and files, in a note of its own. Notes are never changed or replaced, so your edits are safe.

For folders from before this version, open **What I already have** and click **Read a folder**. Its files and posts won't be saved again, and new ones go into a folder of the same name in `Downloads/twitter`. New replies to conversations in those old notes are skipped too.

`python merger.pyw` joins all notes in the folder it is run from into one.

## Code

| File | |
| --- | --- |
| `src/hook.js` | Runs in the page and passes on the timelines that X loads |
| `src/parse.js` | Turns those into plain posts. Fix this one when X changes its data |
| `src/note.js` | Writes the note |
| `src/plan.js` | Dates, addresses, and which posts to open |
| `src/run.js` | Goes through the pages |
| `src/background.js` | Downloads, and what was saved before |
| `src/panel.js` | The panel |

`node --test tests/all.test.js` runs the tests.
