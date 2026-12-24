# Canvas Tools

Four small tools for the [Obsidian](https://obsidian.md) canvas, each with its own switch.

| Tool | What it does |
| --- | --- |
| [Portals](#portals) | Click a canvas shown inside another canvas to open it |
| [Fit cards to their text](#fit-cards-to-their-text) | A card grows as you type and pushes the cards it touches |
| [Scroll mode](#scroll-mode) | Switch between mouse and trackpad scrolling in one click |
| [Properties](#properties) | Read a canvas's properties on the canvas, and hide them again |

[Install](#install) · [Settings](#settings) · [What it changes](#what-it-changes) · [Limits](#limits) · [Development](#development)

## Install

Needs Obsidian 1.8.7 or later, on a computer. It does not run on phones or tablets.

**By hand**

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/canvas-tools/`.
3. Restart Obsidian and turn on **Canvas Tools** in *Settings > Community plugins*.

**With [BRAT](https://github.com/TfTHacker/obsidian42-brat)**: *Add beta plugin*, then this repository's address.

All four tools start switched on.

## Portals

![A canvas about haemoglobinopathies. The large area on the right is a portal showing the whole sickle cell canvas](images/portal.jpg)

A portal shows one canvas inside another. It comes from [Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas), which this tool needs. Two things change:

- **Click a portal** and its own canvas opens. A portal inside a portal works too: the smallest one under the pointer wins.
- **What is inside is locked**, so you cannot move or edit it by accident. Links inside still work.

In the settings you can choose click, double-click or Cmd/Ctrl-click, and whether it opens in a new tab. The command *Open the canvas behind the selected portal* does the same from the keyboard.

## Fit cards to their text

![Left: a card with only a heading. Middle: more text, the card has grown and the card below has moved down. Right: after editing, the heading is larger and the card has grown to match](images/fit.jpg)

A card grows as you type, as above. The text on screen is measured, so headings and callouts are included. If your theme draws a card larger than its editor, as in the third picture, the card grows once more when you finish.

- **Touching cards move along**, within 20 pixels below or to the right, and so on down the chain. Groups and portals never move.
- **Width** can *grow* up to a maximum (the default, 400 pixels), *fit* the text both ways, or stay *off*.

Only the card you edit is resized. Existing cards are left as they are.

## Scroll mode

![The status bar with the switch at the right, "Scroll: Mouse"](images/scroll.jpg)

Click **Scroll: Mouse** or **Scroll: Trackpad** in the status bar, or use the command *Toggle canvas scroll mode*.

- **Mouse**: the wheel zooms, and dragging with the middle button moves the canvas.
- **Trackpad**: two fingers move the canvas, and pinching zooms.

## Properties

![A canvas about sickle cell disease. A sheet in its top left corner shows the title, tags, related canvases, date and aliases](images/properties.jpg)

The button in a canvas's top left corner unfolds a sheet with the canvas's properties. The same button folds it back. For a hotkey, use the command *Show or hide canvas properties*.

- **Links** open, and Cmd/Ctrl-hover previews them. **Tags** search your vault.
- **Long lists** show the first six values, then a button for the rest.
- **Empty properties** are left out unless you ask for them. You can also name properties to leave out.
- **When a canvas opens**, the sheet is as you last left it. You can make it always shown or always hidden instead.

The sheet is read-only. It shows the `metadata.frontmatter` part of the canvas file, which is where [Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas) keeps a canvas's properties; use that plugin to add or edit them.

## Settings

![The settings page: one card for each tool, with its switch](images/settings.jpg)

*Settings > Canvas Tools*. Each switch takes effect at once. Click a card for its options.

## What it changes

The plugin never writes a file itself. Fitting a card changes its size in the open canvas, and Obsidian saves that as it saves a resize by hand. Nothing goes online.

## Limits

- Canvas has no official programming interface for most of this, so an Obsidian update can break a tool. Switch it off and [report it](../../issues).
- An image that loads late, or a diagram, may not be counted in a card's height.

## Related

- [Custom SRS](https://github.com/raknah/obsidian-custom-srs): spaced repetition on your canvases.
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
