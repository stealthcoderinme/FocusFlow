# FocusFlow — User Guide for Visually Impaired Users

This guide walks through every feature of FocusFlow from installation to
daily use. It is written so it works whether you are reading it visually
or listening to it through a screen reader. Headings are properly nested,
keyboard instructions come before mouse instructions throughout, and there
are no diagrams that carry information not also written in plain text.

If you are a sighted person reading this on behalf of a friend, family
member, or colleague who is visually impaired — the instructions are the
same. Read them in order, and skip the sections labelled "If you are
sighted" if they don't apply.

---

## Section 1 — Before you install

### What FocusFlow does

FocusFlow is a browser extension that adds keyboard controls and
accessibility helpers to any page that has a video player. It works on
YouTube, Vimeo, Coursera, Udemy, and most corporate learning platforms.
You install it once; from then on, every video page you open will have
the FocusFlow controls available.

### What it does not do

FocusFlow will not click play for you, will not advance through videos
on its own, and will not pretend to watch videos while you are away.
Every action that affects playback — including resuming after a pause —
requires you to press a key or activate a button. This is by design.

### What you need

- A computer running Chrome, Edge, Firefox, or another Chromium-based
  browser. Safari is not supported.
- A screen reader if you use one. FocusFlow has been built to work with
  NVDA, JAWS, VoiceOver, and Orca.
- The FocusFlow extension folder (the one that contains `manifest.json`).
  If you received it as a `.zip` file, unzip it first to a location you
  can find again, such as your Documents folder.

---

## Section 2 — Installing the extension

### On Chrome, Edge, Brave, or Opera

1. Open a new tab.
2. In the address bar, type: `chrome://extensions` and press Enter. On
   Edge this is `edge://extensions`; on Brave it is `brave://extensions`.
3. Find the toggle labelled "Developer mode" — it is in the top right
   of the page. Activate it. With a screen reader, you can usually find
   this by pressing the letter B for buttons until your reader announces
   "Developer mode, switch, off." Press Space to turn it on.
4. A row of new buttons appears. Find the one labelled "Load unpacked"
   and activate it. A folder picker opens.
5. Navigate to the folder where you unzipped FocusFlow. Select the
   folder itself — not any file inside it — and confirm. The folder
   contains `manifest.json`; if your file picker shows that file, you're
   in the right place.
6. The extensions list now shows "FocusFlow — Study Video Enhancer."
   Installation is complete.

### On Firefox

1. Open a new tab.
2. In the address bar, type: `about:debugging#/runtime/this-firefox` and
   press Enter.
3. Find the button "Load Temporary Add-on" and activate it.
4. A file picker opens. Navigate into the FocusFlow folder and select
   the file `manifest.json` — on Firefox you select the file, not the
   folder.
5. FocusFlow appears in the list of temporary extensions.

Note: temporary add-ons in Firefox are removed when the browser closes.
You will need to repeat steps 1–4 each time you start Firefox until a
signed version is published.

### Verifying it installed correctly

Open any YouTube video. Then activate the extensions menu in your
browser toolbar (in Chrome, this is the puzzle-piece icon; with a screen
reader, you can usually find it by tabbing through the toolbar). You
should see "FocusFlow" listed. Pinning it to the toolbar makes it
easier to reach later — there is usually a pin button next to its name.

---

## Section 3 — First-time setup for screen reader users

This section turns on the features that matter most if you rely on a
screen reader. You can do this once and forget about it.

### Open the settings page

1. Activate the FocusFlow toolbar button. A small popup window opens.
2. Find the button in the popup labelled "Open settings" — it is in
   the top right of the popup. Activate it.
3. A new tab opens with the full settings page. This page is laid out
   as a series of cards. Each card has a heading; you can navigate
   between them by pressing H in your screen reader.

### The settings that matter for accessibility

In the card headed "Focus and accessibility," set the following:

- **Pause when this tab is hidden.** Turn this on. It means that when
  you switch to another tab — for example, to look up a word in a
  dictionary tab — the video pauses immediately so two audio streams
  do not play at once. When you return to the tab, the video stays
  paused, and you press the space bar or the play key to resume.
- **Show "Resume" prompt when site pauses unexpectedly.** Turn this on.
  Some learning platforms will pause your video automatically if you
  haven't clicked anything for a while. When that happens, FocusFlow
  shows a prompt with a Resume button. Your screen reader will announce
  "Player paused by site. Press Enter to resume," and the Resume button
  will already have keyboard focus, so pressing Enter resumes playback.
- **Dwell-click duration (milliseconds).** Leave this at zero unless you
  also have motor difficulties. If you do, see Section 6.
- **Pomodoro break reminder.** This is optional. Turning it on means
  that after a configurable amount of active study time (default 25
  minutes), the video pauses and a break prompt appears. Your screen
  reader will announce it. If you take notes between video sections
  anyway, you may not need this.
- **Keyboard shortcut debounce (milliseconds).** Leave this at zero
  unless you find that your shortcut keys sometimes register twice
  when you only meant to press them once. If that happens, set this
  to 250 or 500.

There is no "Save" button. Settings save automatically as you change
them. You can close the tab when you're finished.

---

## Section 4 — The keyboard shortcuts

All FocusFlow features are reachable from the keyboard. There are two
layers of shortcuts.

### Browser-level shortcuts (work even when the page is not focused)

These are configured by your browser, not by FocusFlow, but FocusFlow
suggests defaults:

- **Alt + Space** — toggle play and pause.
- **Alt + Period** — increase playback speed by 0.25.
- **Alt + Comma** — decrease playback speed by 0.25.
- **Alt + Shift + N** — go to the next video in a playlist.
- **Toggle distraction-free mode** — no default key. If you want a global
  shortcut for this, you'll need to assign one yourself; see "Customising
  these shortcuts" below. The page-level shortcut **D** still works
  whenever the tab is focused.

Why no default for distraction-free mode: Chrome limits extensions to
four commands with default key bindings. FocusFlow has five commands;
distraction-free mode is the one that doesn't get a default, because
the page-level `D` shortcut already covers the cases where distraction-
free mode is useful (the tab has to be focused for the mode to mean
anything). On Firefox the four-command limit doesn't apply, but the
manifest is shared across browsers, so the behaviour is the same.

### Customising these shortcuts

These keys are configured by your browser, not by FocusFlow, but
FocusFlow suggests defaults for four of the five commands. To change
any of them, or to assign a key to "toggle distraction-free mode," go
to the FocusFlow settings page, find the card "Browser-level keyboard
shortcuts," and activate the button "Open browser shortcuts page."
This takes you to your browser's own shortcut editor, where each
FocusFlow command is listed as a row with an editable key combination.
On the FocusFlow settings page, find the card headed "Browser-level
keyboard shortcuts" and activate the button "Open browser shortcuts
page." This takes you to your browser's own shortcut editor, where each
FocusFlow command is listed as a row with an editable key combination.

### Page-level shortcuts (work when a video page has focus)

These work whenever your browser tab with a video is the focused window
and you are not currently typing into a text field. The defaults are:

- **J** — jump backward 10 seconds.
- **L** — jump forward 10 seconds.
- **N** — go to the next video.
- **D** — toggle distraction-free mode.
- **M** — toggle ad muting.
- **Shift + period** — speed up.
- **Shift + comma** — slow down.

These are also customisable. On the settings page, the card "Page-level
keyboard shortcuts" lists each action with a text box. Type your
preferred combination — for example, `ctrl+shift+n` — into the box and
press Tab. The new binding saves automatically.

A note on conflicts: YouTube already uses J and L for backward and
forward, and the spacebar for play and pause. FocusFlow's defaults
deliberately overlap with YouTube's so the experience feels consistent.
If you use a different platform whose own shortcuts are different, you
may want to change FocusFlow's bindings to match.

### Shortcuts will not fire while you are typing

If you are typing into a search box, a comment field, or any other
editable area, FocusFlow's shortcuts are suspended. This means pressing
J in the YouTube search box really does type the letter J — it does not
jump backward. To use shortcuts again, click outside the text field or
press Escape.

---

## Section 5 — Daily use, step by step

### Opening a video and starting playback

1. Open a video URL the normal way. For example, paste a YouTube link
   into a new tab.
2. The page loads. Your screen reader announces the page title.
3. To start playback, press the spacebar or your platform's normal
   play key. FocusFlow does not change how playback starts.

### Adjusting playback speed

The most common use of FocusFlow for many users is speeding up audio
content. Voices read at 1.0× speed are often slower than people prefer
once they get used to faster reading.

1. From the video page, press **Shift + period** to speed up by 0.25.
2. Your screen reader will announce, for example, "1.25 times."
3. Repeat to keep speeding up, up to the configured maximum (default
   3.0×).
4. Press **Shift + comma** to slow back down.

The speed you set is remembered per-website. The next time you visit
that site, FocusFlow applies the same speed automatically — and your
screen reader will announce the speed when the video begins.

If you prefer to set a specific speed directly, open the FocusFlow
popup, find the "Speed" section, and either:

- Use the slider — your screen reader announces the value as you change
  it with the arrow keys.
- Use one of the preset buttons (1×, 1.25×, 1.5×, 1.75×, 2×).

### Jumping backward and forward

This is the feature most often requested by users who listen rather
than watch. If your screen reader was describing a complex diagram
when an important word was spoken, you can simply jump back ten
seconds.

1. Press **J** to jump backward 10 seconds. Screen reader announces
   "Backward ten seconds."
2. Press **L** to jump forward 10 seconds. Screen reader announces
   "Forward ten seconds."

You can change the jump duration in settings. On the settings page, in
the card "Playback intervals," there are two fields: "Backward jump
seconds" and "Forward jump seconds." Set them to whatever feels right.
Twenty seconds is a common preference for users who take notes; five
seconds is common for users doing detailed transcription work.

### Switching tabs without losing your place

This is one of the features built specifically for users who rely on
audio. The problem it solves: you are listening to a lecture, you want
to look up a term in another tab, and the video keeps playing in the
background while you are reading the dictionary entry — so when you
return, you have lost thirty seconds.

With "Pause when this tab is hidden" turned on:

1. While the video is playing, switch to another tab. Use Ctrl+Tab,
   Ctrl+number, or click another tab — any method works.
2. The video pauses immediately, the moment the tab loses visibility.
3. Do whatever you went to do in the other tab.
4. Return to the video tab.
5. The video stays paused. Your screen reader announces "Paused —
   switched tabs."
6. Press the spacebar to resume from exactly where you left off.

This is deliberate. The video does not resume by itself when you come
back. You decide when to keep listening.

### Handling unexpected pauses from the platform

Some learning platforms — corporate compliance training, several major
LMS systems — will pause a video if they detect no mouse movement or
clicks for a few minutes. This is meant to catch people who walked
away. It is poorly suited to users who are listening to audio and not
moving a mouse.

With "Show Resume prompt" turned on:

1. The platform pauses the video without you doing anything.
2. FocusFlow notices that no key or click happened just before the
   pause, and concludes the platform did this on its own.
3. A prompt appears in the centre of the page with the heading "Player
   paused by site." Your screen reader announces the heading and then
   "Press Enter to resume."
4. Keyboard focus is already on the Resume button. Press Enter.
5. The video resumes. Your screen reader confirms with "Resume prompt
   dismissed."

If you actually meant to walk away and don't want to continue, press
Tab once to move to the second button, "Stay paused," and press Enter.
The prompt closes and the video remains paused. You can resume manually
later.

A subtle but important point: this prompt only appears when *the
platform* paused the video, not when *you* paused it. If you press
spacebar to pause your own video and walk away, no prompt appears. The
prompt is specifically for the case where the system stopped you
without your asking.

### Reading chapter titles and jumping between sections

If a video has chapters — most YouTube tutorials do, and many course
videos do too — FocusFlow extracts them and makes them available in
the popup.

1. Open the FocusFlow popup.
2. Find the section "Chapters." If chapters are available, the section
   appears with a list of buttons. Each button announces the chapter
   timestamp followed by the chapter title — for example, "Three
   minutes twenty seconds, Introduction to the topic."
3. Use Tab to move between chapters, or use your screen reader's list
   navigation.
4. Press Enter or Space on the chapter you want. The video jumps to
   that point.

If a video has no detectable chapters, the section is hidden from the
popup so it does not clutter the layout.

### Distraction-free mode

This feature hides recommendation panels, comments, and sidebars on
sites that have them — most notably YouTube. For sighted users it is a
visual focus aid. For screen reader users, the practical benefit is
that pressing Tab no longer cycles through a hundred recommended
videos before reaching the controls you want.

To toggle it: press **D** while a video page is focused. Or open the
popup and find the toggle "Distraction-Free Mode."

When on, your screen reader will find substantially fewer interactive
elements on the page when you press Tab. Turning it off restores the
full page.

---

## Section 6 — If you also have motor difficulties

Many users who have visual impairments also experience motor
difficulties — sometimes from the same underlying condition, sometimes
from age, sometimes from repetitive strain. If pressing keys precisely
is sometimes hard, two settings help.

### Keyboard shortcut debounce

If a single keypress sometimes registers as two, set "Keyboard shortcut
debounce" to 250 or 500 milliseconds. After the shortcut fires once,
the same shortcut is ignored for that duration. Different shortcuts
pressed in sequence are not affected — only the same one repeating.

So if you press J and your finger lingers a moment, you'll get one jump
backward, not two or three. But if you press J and then immediately L,
both fire normally.

### Dwell-click

This lets you trigger a button by hovering over it without clicking.
It applies only to FocusFlow's own buttons — the popup controls and
the Resume / break prompts. It never synthesises clicks on the page
itself.

To enable it: in settings, set "Dwell-click duration" to a value in
milliseconds. Six hundred is a reasonable starting point; users with
significant tremor often prefer 800 or 1000. Setting it to zero
disables the feature.

How it works: hover the pointer over a FocusFlow button. After your
chosen duration, the button activates as if you had clicked it. If you
move the pointer away before the time is up, nothing happens. A subtle
visual ring fills around the button while the timer runs, but if you
have prefers-reduced-motion set in your operating system, you'll get a
steady highlight instead.

The reason this is limited to FocusFlow's own buttons: synthesising
clicks on third-party page elements would be both unreliable (the
target site has its own click handlers and may not respond as
expected) and ethically dodgy (it makes the extension behave as if you
were interacting with the site when you weren't). FocusFlow's own
buttons are the boundary.

---

## Section 7 — Pomodoro breaks

If you have turned on "Pomodoro break reminder" in settings, here is
what happens during a study session.

1. You start watching a video. The Pomodoro timer begins counting your
   active study time — that is, time during which the video is actually
   playing and the tab is in focus. Pausing the video pauses the timer.
2. After your configured interval (default 25 minutes of active study),
   the video pauses on its own and a break overlay appears in the
   centre of the screen.
3. Your screen reader announces, for example: "Time for a break. You
   have studied for 25 minutes. Suggested break: 5 minutes."
4. Three buttons are available, in this Tab order:
   - **Done — back to studying.** Press Enter to dismiss the overlay.
     The video stays paused; press spacebar when you are ready to
     resume.
   - **Snooze 5 min.** Pushes the next break reminder out by five
     minutes.
   - **Turn off Pomodoro.** Disables the feature entirely. You'll have
     to turn it back on from settings if you change your mind.
5. The overlay closes. The video does not auto-resume. You decide
   when to press play.

The button you press first by default is "Done — back to studying," so
if you want to dismiss and continue, all you have to do is press Enter
twice — once for the prompt, then spacebar to play.

---

## Section 8 — When something goes wrong

### My screen reader is announcing speed changes too often

The polite live-region announcement fires every time the speed
changes, including when you adjust the slider in the popup. If this is
distracting, you can turn off visual cues entirely. There isn't yet a
separate toggle for screen-reader announcements alone — if you want
that, please file an issue.

### The Resume prompt didn't appear when I expected it

A few possibilities:

- The pause happened within 1.5 seconds of you pressing a key or
  clicking. FocusFlow assumes that pause was yours, not the platform's.
- The video reached its natural end. End-of-video pauses don't trigger
  the prompt.
- An ad just finished or just started. FocusFlow doesn't prompt during
  ad transitions because platforms pause and restart the content video
  legitimately around ads.
- You are on a site where the video uses an unusual technique that
  hides its pause events. If this is consistent for one platform, the
  fix is to write a custom adapter for that platform; see
  `docs/ADD-PLATFORM.md`.

### The popup feels cramped with my screen reader

The popup is a small window — about 360 pixels wide — by extension
convention. Every control inside is properly labelled and reachable
with Tab, but it is dense. The settings page is more screen-reader
friendly for browsing all options. You can reach it from the popup, or
go directly: in Chrome it appears in the extensions menu under
FocusFlow's name as "Options."

### Dwell-click is firing buttons I didn't mean to activate

Increase the dwell duration. Six hundred milliseconds is the suggested
default but some users need 1000 or more. The setting accepts up to
2000 (two seconds). If even two seconds is too short, set the value to
zero to disable dwell entirely and use clicks or Enter instead.

### A keyboard shortcut isn't doing anything

Two checks:

- Make sure the focused element isn't a text field. If the page has
  loaded a search box that has automatically taken focus, your
  keystrokes go there instead of to FocusFlow. Press Escape, or click
  somewhere blank on the page, and try again.
- Check your settings for that shortcut. If you've changed the binding
  and don't remember the new combination, the settings page lists all
  current bindings under "Page-level keyboard shortcuts."

---

## Section 9 — Privacy

FocusFlow runs entirely in your browser. It does not phone home, does
not log your viewing history, does not send any data to any server.
Settings are stored using the browser's own settings sync, which means
they may travel between your own devices if you have browser sync on,
but they do not leave your account.

If you are a screen reader user evaluating extensions for a workplace
where privacy matters, the source code for FocusFlow is open. Every
line is readable, and there are no minified bundles. The folder you
installed contains the running code.

---

## Section 10 — Getting more help

If you find a feature that is announced incorrectly, a button that has
no label, a focus order that jumps around, or anything else that makes
the extension less usable with assistive technology — please file an
issue. Accessibility bug reports are treated as priority bugs, not
feature requests.

The repository for FocusFlow is on GitHub. The README in the project
folder has the URL. When filing a screen-reader-related issue, please
include:

- Which screen reader and version you are using (NVDA 2024.x, JAWS
  2024, VoiceOver on macOS 14, etc.).
- Which browser and version.
- The page you were on when the issue happened (the URL is fine; the
  specific video isn't required).
- What you did, what you expected, and what happened instead.

The more detail, the faster the fix.
