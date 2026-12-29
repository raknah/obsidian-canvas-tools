# Canvas Tools

Six small tools for the [Obsidian](https://obsidian.md) canvas, each with its own switch.

| Tool | What it does |
| --- | --- |
| [Portals](#portals) | Click a canvas shown inside another canvas to open it |
| [Fit cards to their text](#fit-cards-to-their-text) | A card grows as you type and pushes the cards it touches |
| [Ruler](#ruler) | Give every card on a canvas the height of its text, in one click |
| [Eraser](#eraser) | Take out every line that matches a pattern, in one click |
| [Scroll mode](#scroll-mode) | Switch between mouse and trackpad scrolling in one click |
| [Properties](#properties) | Read a canvas's properties on the canvas, and hide them again |

[Install](#install) · [Keys](#keys) · [Settings](#settings) · [What it changes](#what-it-changes) · [Limits](#limits) · [Development](#development)

## Install

Needs Obsidian 1.8.7 or later, on a computer. It does not run on phones or tablets.

**By hand**

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/canvas-tools/`.
3. Restart Obsidian and turn on **Canvas Tools** in *Settings > Community plugins*.

**With [BRAT](https://github.com/TfTHacker/obsidian42-brat)**: *Add beta plugin*, then this repository's address.

All six tools start switched on.

## Portals

![The canvas Headaches shows the canvas Trigeminal neuralgia inside it. A click opens it, and the way back leads out again](images/portal.gif)

A portal shows one canvas inside another. It comes from [Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas), which this tool needs. Two things change:

- **Click a portal** and its own canvas opens. A portal inside a portal works too: the smallest one under the pointer wins.
- **What is inside is locked**, so you cannot move or edit it by accident. Links inside still work.

In the settings you can choose click, double-click or Cmd/Ctrl-click, and whether it opens in a new tab. The command *Open the canvas behind the selected portal* does the same from the keyboard.

## Fit cards to their text

![Three lines are written into a card, which grows, and the cards below move down](images/grow.gif)

A card grows as you type. The text on screen is measured, so headings and callouts are included. If your theme draws a card larger than its editor, as at the right of the picture below, the card grows once more when you finish.

![Left: a card with only a heading. Middle: more text, the card has grown and the card below has moved down. Right: after editing, the heading is larger and the card has grown to match](images/fit.jpg)

- **Touching cards move along**, within 20 pixels below or to the right, and so on down the chain. Groups and portals never move.
- **Width** can *grow* up to a maximum (the default, 400 pixels), *fit* the text both ways, or stay *off*.

Only the card you edit is resized. For the cards you already have, use the ruler.

## Ruler

![Six cards are too tall or cut off. The ruler is pressed, and each fits its text](images/ruler.gif)

The ruler button at the top of a canvas gives every card the height of its text, including cards off screen. The drawn card is measured, so your theme, formulas, pictures and code count. Widths and centres stay.

If cards now overlap, a message names them. Nothing else is moved.

## Eraser

![Source lines on a canvas are erased with one press](images/eraser.gif)

The eraser button at the top of a canvas takes out every line that matches a pattern: comments, sources, `TODO`, or anything you can describe.

- **Choose the pattern first**, in *Settings > Canvas Tools > Eraser*. The lines it would erase in the open canvas are listed under it.
- **Source lines**, the pattern it starts with, fits the way the author names their own books and slides. *Comments* takes lines written as `%%…%%`. *New pattern…* is yours to write.
- **A pattern** is a regular expression, tried on each line. A match anywhere takes the whole line. For example, `^TODO` takes the lines that begin with TODO.
- **Left alone**: code blocks, and a card that holds nothing but matching lines.

Card sizes stay, so press the ruler afterwards.

**Undo**: for both tools, one Cmd/Ctrl + Z takes the whole change back. A copy of the canvas is also saved first, in `.obsidian/plugins/canvas-tools/backups/`. The plugin never clears that folder.

Both are also commands, so they can have a hotkey: *Fit all cards on this canvas to their text* and *Erase the lines on this canvas that match the chosen pattern*.

## Scroll mode

![The status bar with the switch at the right, "Scroll: Mouse"](images/scroll.jpg)

Click **Scroll: Mouse** or **Scroll: Trackpad** in the status bar, or use the command *Toggle canvas scroll mode*.

- **Mouse**: the wheel zooms, and dragging with the middle button moves the canvas.
- **Trackpad**: two fingers move the canvas, and pinching zooms.

## Properties

![A sheet unfolds in the corner of a canvas with its tags and related canvases. One is followed, and the sheet folds away](images/properties.gif)

The button in a canvas's top left corner unfolds a sheet with the canvas's properties. The same button folds it back. For a hotkey, use the command *Show or hide canvas properties*.

- **Links** open, and Cmd/Ctrl-hover previews them. **Tags** search your vault.
- **Long lists** show the first six values, then a button for the rest.
- **Empty properties** are left out unless you ask for them. You can also name properties to leave out.
- **When a canvas opens**, the sheet is as you last left it. You can make it always shown or always hidden instead.

The sheet is read-only. It shows the `metadata.frontmatter` part of the canvas file, which is where [Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas) keeps a canvas's properties; use that plugin to add or edit them.

## Keys

The faint **⌘** at the top of a canvas shows the keys that work at that moment, for these tools and for the canvas itself. Point at it to see them, or click to keep the list open. The tools have no hotkeys until you set them: the list leads you to Obsidian's page for that.

## Settings

![The settings page in version 0.3.0: one card for each tool, with its switch](images/settings.jpg)

*Settings > Canvas Tools*. Each switch takes effect at once. Click a card for its options. The picture was taken before the ruler and the eraser were added.

## What it changes

The plugin never writes a canvas file itself. The tools change the open canvas, and Obsidian saves that as it saves a change by hand. The only files the plugin writes are the copies the ruler and the eraser keep. Nothing goes online.

## Limits

- Canvas has no official programming interface for most of this, so an Obsidian update can break a tool. Switch it off and [report it](../../issues).
- An image that loads late, or a diagram, may not be counted in a card's height.

## Related

- [Custom SRS](https://github.com/raknah/obsidian-custom-srs): spaced repetition on your canvases.
- [Literature Reader](https://github.com/raknah/obsidian-literature-reader): a PDF beside its note, with every mark in both.
- [Theme Settings](https://github.com/raknah/obsidian-theme-settings): a settings page for your theme.

The pictures show the author's own theme; the plugin takes its colours from yours. The canvases are one student's study notes, not medical advice.

## Development

```bash
npm install
npm run check   # types, build, tests
```

The build lands in `dist/`.

## Licence

[MIT](LICENSE)
