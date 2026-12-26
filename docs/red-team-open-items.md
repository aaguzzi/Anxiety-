# Items left from the red-team checks

Rounds of fixes and checks ran until a round found nothing harmful and nothing confusing that its own
changes had caused (round 17, December 2026). The checks confirmed each item below on the current build,
and none of them is a regression. All were measured in a desktop browser with Android fonts and text
zoom; none has been tried on a phone. They are listed most noticeable first.

## Confusing

- **Settings, Daily reminder (TalkBack).** Turning the switch on or off, or changing the time, moves
  focus to the "Settings" title at the top, which is usually scrolled out of view. The result is
  never read out: "Reminder set for …", "Off", or "Notifications are blocked …". This happens because
  the switch and the time field are disabled while the reminder is being set. Fix: keep them enabled,
  ignore a second toggle while one is pending, link the status line to the switch with
  `aria-describedby`, and write the result to a hidden `role=status` node after each change.
- **Check-in results, "Save note" (TalkBack).** After saving, focus drops to the page and "Note
  saved" is not read, because the button disables itself. Home's Previous day and Next day lose the
  reading place the same way at the ends of the week. The day is still read there, because the
  caption is live. Fix: use `aria-disabled` with a click guard instead of `disabled`, and write
  "Note saved." to a hidden status node.
- **Written exercises at the largest text look finished when they open.** At 360x640 and 200% text,
  five exercises open on a screen that ends with a complete card and nothing below it. No field, no
  button, and no sign that the page goes on. They are Coming Back to Now, Leaves on a Stream, Name the
  Story, One Small Step and Thought Labeling. Fix: show the app's shared "more below" cue (the one the
  main-button screens use) until the step's first field or button scrolls into view.

## Minor

- **A saved meditation is read with its whole request.** TalkBack reads the play button as title +
  full request (up to 600 characters) + length and date, and "Show more" makes no difference to it.
  Fix: name the button from the title and the length and date (`aria-labelledby`), and give the
  request as its description.
- **Few headings for TalkBack's heading navigation.** None in Settings, Voice & sounds, Welcome,
  exercises or SOS. The section titles on Home and Meditate are not headings, and neither is the
  "Check-in history" title. Fix: `role="heading"` with levels on the layer titles, section labels and
  multi-step exercises' step names; nothing visible changes.
- **Emoji still read aloud** in a few places: The Observer Self's slide icons ("cloud", "sun behind
  small cloud" …), Values Compass's area names in its intention fields and closing screen, Make Room's
  finished-step tick, and "Note saved ✓". Fix: `aria-hidden` on each. Make Room's tick needs a hidden
  "Done." in its place.
- **Voice & sounds, the playing dot.** On narrow screens (about 320–350 wide) at 86–102% text, the
  round dot on the playing voice's Stop can touch the top of the description's letters. Fix in
  `src/index.css`: `.voice-listen-dot` at `min(26px, 1.45em)`. The checks measured no touch at that
  size.
- **Name the Story, unusual answers.** An answer that starts with "My" or "A", or is typed in
  quotes, gives an odd practice phrase, such as "Oh, there goes the My story again." A narrow fix is
  worked out: remove a pair of quotes around the whole answer, and only when the answer already names
  a story, use "my …" in place of "the …". Thought-style answers such as "My boss hates me" keep
  their words.
- **Settings, Anthropic API key.** "Show" turns into the narrower "Hide", so the button and the field
  shift by 4–11 px. Fix: keep the button the width of its longer word.
- **SOS from the Welcome screen** brings Welcome back at the top. This only matters at large text,
  where Welcome scrolls. Settings, history and Voice & sounds now keep their place under SOS;
  Welcome could do the same.
- **Check-in history, jumping to an old month** can freeze for about two seconds once there are
  years of daily check-ins.

## Checked only off the phone
- After typing in an exercise and closing it with the phone's Back, switching to another app and
  back no longer shows a focus ring. This was checked in desktop Chromium, not in Android's WebView.
- Everything for screen readers (reading order, live announcements, the SOS pill read first, screens
  below a dialog hidden from TalkBack) was checked from Chromium's accessibility tree, which is what
  Android's WebView gives TalkBack. TalkBack itself has not been tried.
