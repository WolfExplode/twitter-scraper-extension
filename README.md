# Twitter Scraper for Obsidian

A browser extension that saves a Twitter/X account's posts, conversations, photos, videos and voice posts as Obsidian notes. Text is kept in its original language, also where X shows a translation.

It reads the data that X loads for the page, not the page's layout, and downloads the media itself. Nothing is sent anywhere.

## Install

1. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder. If it is there from before, click its reload button.
3. Open its **Details** and turn on **Allow access to file URLs**, so that it can see what you already have.
4. Reload any open X tabs. The panel is at the top right, and the toolbar button hides it.

Sign in to X first, as search doesn't work without.

## Use

Open an account's profile. The panel fills in the account, and a folder name under **Options**. Choose the days in the calendar, click **Search on X**, and then **Start**.

- Click the first and the last day, or drag over them. Click the month's name to go to another month or year.
- The days stay as you chose them, also on other pages and for other accounts. A green dot is a day that you have posts of.
- **Whole month** selects the month that the calendar shows.
- **Search on X** only opens X's search for the selected days, and saves nothing.
- **Start** saves whatever is on the page that is open: a search, a post with its replies, or a tab of a profile. It doesn't look at the calendar.
- Days are in your own time zone, like the dates that X shows.

The search is for the posts of the account under Top, and a run scrolls it to its end. For a long time, search a month or so at once, as each search is one long scroll. It gives X exact times, as its `since:` and `until:` go hours past their dates. Top also gives the posts that the account replied to, which Latest leaves out. With **Open posts to get all replies**, it then opens each post that has more replies than were found.

- **Keep the tab visible.** X stops loading in a hidden tab, so the run waits until you are back. A window of its own works well.
- **Pause, close or restart** whenever you like. The run is kept, and **Resume** works in any X tab.
- **Save what's there** ends the run early and saves what it found.
- **It goes easy on X.** It rests 5 to 10 seconds between pages and two minutes after every 25, and waits when X says that few requests are left.
- **If X asks to slow down**, it waits for as long as X says and a bit more, longer each time. At the fourth time within six hours it pauses.
- **If X refuses** (error 401 or 403), it pauses at once. Check your account before you resume.
- **At most 200 pages a day** are opened, for all accounts together. Then it pauses, and you can resume the next day. Change the number under **Options**. Scrolling isn't counted.
- **History** lists the last 50 runs and what they saved. It is only for reading: clearing it changes nothing about what counts as saved.

None of this rules out that X locks or bans an account, as its terms don't allow scraping without permission.

## What you get

```
Downloads/twitter/Name (@account)/
    @account.md
    scraped.json
    attachments/
```

```
![[avatar_account_abc_200x200.jpg|18]]**@account** [Dec 08 2025 11:03 UTC](https://x.com/i/web/status/1)
Text of the post
![[Uh8iwW-Dw2JmvwBF.mp4|vid-20]]
	![[avatar_other_def_200x200.jpg|18]]**@other** [Dec 08 2025 11:15 UTC]
	A reply
```

Each account has one note, with the newest conversation first. Every run adds to it: new conversations go above the first one that is older, and new comments below what they answer.

Dated notes from earlier versions, like `@account 2025-01-01 to 2025-12-31.md`, are merged into it at the end of the next run for that account:

- Conversations are sorted by date. The same post is kept once, and a reply that was saved apart goes back below the post it answers, if `scraped.json` tells which that is.
- The old notes aren't changed or deleted, as an extension can't delete them. `scraped.json` lists them under `merged` and they no longer count, so you can delete them. The run in the history tells when.
- If two notes have the same post with different text, the one in `@account.md` stays, or else the one with more replies. Look before you delete if you edited them.
- Notes with any other name, in folders inside, or with your own text above the first post are never merged.

If there is no `@account.md` but only one such other note with posts in the account's folder, that one is used in its place.

Photos have their original size and videos the best quality there is. Voice posts are `voice_<post id>.m4a`. Links to YouTube are left out of the text.

## What you already have

The output folder itself is the record of what was saved. Nothing about it is kept in the browser. For each account, the folder with its `@name` in it is read, with all folders inside:

- `scraped.json` lists the saved posts. Delete it, and those that aren't in a note either count as new.
- Notes tell which posts older ones have, so folders from before this version just work.
- Photos, videos and the rest count as saved if the file is there, in whatever folder.

With **Only what's missing**, a run adds new conversations to the account's note, and completes those that you have:

- It opens posts again that have more comments on X than in your notes, if **Open posts to get all replies** is on. It remembers in `scraped.json` how many X counted, so a post is opened again only once it has new ones.
- Missing comments are added to the note that has the post, below what they answer. Nothing in a note is ever removed or reworded, so your edits and translations stay. Added comments are in their original language.
- Photos and videos that a note shows but that aren't in the folder are downloaded again.

To complete one post, open it and click **Start**. To complete an account, search for the days and click **Start**. Don't edit a note while a run is saving to it.

A comment counts as there if the note has one of that account and minute, as notes have no links for comments. Text that is wrong or missing within a post isn't repaired.

Turn **Only what's missing** off to write everything in a new note, named after the days or the date, and change none.

Tweets on X that you have get an outline, and a line below that tells of their comments:

- **Green**: all comments are saved, or there are none.
- **Orange**: `Saved, with 2 of 5 comments`. X counts only direct replies.
- **Green** with `X didn't show more`: X counts more, but didn't show them when the post was opened.
- **Grey**: saved, but it can't be told yet how many of its comments are. Open the post, and the comments that X shows settle it. A run over it settles it for good.

A comment without an outline isn't saved. To get what is missing, open the post and click **Start**.

An account's replies to its own posts count as comments, so threads work the same way. Notes don't have the ids of replies. They are found by the minute and order of the posts in `scraped.json`, which also keeps what each reply answers. If that fails, the account and minute are used.

Turn all this off under **Options**.

### Hiding reposts

Turn on **Hide reposts on X** under **Options** to hide them in every timeline, except on the Reposts tab of a profile. This only changes what you see. Reposts are never saved, with or without it.

### Saving in another folder

Under **Options**, enter any folder on this PC, such as `D:\Archive\twitter`. What is in the old one stays there, so move it along if you want it to count.

A browser can only save inside of Downloads. For a folder elsewhere, run `link/install.cmd` once, on Windows. It lets the extension start `link/host.ps1`, which makes `twitter-scraper-link` in Downloads lead to your folder and can do nothing else. You can delete that link, and it comes back when needed. Run `install.cmd` again after moving the extension. Folders on a network drive don't work.

To see what is there, the extension needs **Allow access to file URLs**, on its details page in `chrome://extensions`. It reads only the output folder.

`python merger.pyw` joins all notes in the folder it is run from into one, whatever their names.

## Code

| File | |
| --- | --- |
| `src/hook.js` | Runs in the page and passes on the timelines that X loads |
| `src/parse.js` | Turns those into plain posts. Fix this one when X changes its data |
| `src/note.js` | Writes the note |
| `src/plan.js` | Dates, addresses, and which posts to open |
| `src/pace.js` | When to wait or stop, to go easy on X |
| `src/fix.js` | Finds what notes lack, and adds it where it belongs |
| `src/merge.js` | Merges the notes of earlier versions into one |
| `src/run.js` | Goes through the pages |
| `src/background.js` | Downloads, and reads the output folder |
| `src/blob.html`, `src/blob.js` | Hands over notes that are too long to save directly |
| `src/shelf.js` | Understands folder listings, notes and `scraped.json` |
| `link/` | Links a folder outside of Downloads |
| `src/mark.js` | Outlines the tweets that you have |
| `src/hide.js` | Hides reposts |
| `src/panel.js`, `src/calendar.js` | The panel |

`node --test tests/all.test.js` runs the tests.
