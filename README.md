# Canvas Tools

Tools for the [Obsidian](https://obsidian.md) canvas, each with its own switch. They need no other plugin.

**[See it in use](https://raknah.github.io/entropic/canvas-tools.html)**: a short film of each tool, and how to draw a map that helps you understand a topic.

| Tool | What it does |
| --- | --- |
| [Styles](#styles) | Borders, alignment and shapes for cards, dashes and arrow heads for lines |
| [New cards](#new-cards) | The size and style a new card begins with |
| [Portals](#portals) | Show a whole canvas inside a card, and click through to it |
| [Find a card](#find-a-card) | Search the canvas you are on |
| [Fit cards to their text](#fit-cards-to-their-text) | A card grows as you type and pushes the cards it touches |
| [Ruler](#ruler) | Give every card on a canvas the height of its text, in one click |
| [Eraser](#eraser) | Take out every line that matches a pattern, in one click |
| [Scroll mode](#scroll-mode) | Switch between mouse and trackpad scrolling in one click |
| [Properties](#properties) | Read them on the canvas, and use them in search, tags, Bases and the graph |

[Install](#install) · [Keys](#keys) · [From Advanced Canvas](#from-advanced-canvas) · [Settings](#settings) · [What it changes](#what-it-changes) · [Limits](#limits) · [Development](#development)

## Install

Needs Obsidian 1.8.7 or later. It also runs on phones and tablets since 0.6.0; it is used on one iPhone. Android and tablets have not been tried.

1. In Obsidian, open *Settings > Community plugins*. In a new vault, press *Exit Restricted mode* there (in older versions, *Turn on community plugins*).
2. Press *Browse* and search for **Canvas Tools**.
3. Press *Install*, then *Enable*.

**By hand**: download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest) and put them in `<your vault>/.obsidian/plugins/canvas-tools/`. The folder `.obsidian` may be hidden; in Finder on a Mac, press `Cmd+Shift+.` to see it. Restart Obsidian and turn on **Canvas Tools** in *Settings > Community plugins*.

All tools start switched on, except *New cards*.

## Styles

![A card is selected. The brush in the bar above it opens a panel with borders, alignment and shapes, each drawn as it looks](images/styles.jpg)

![With the brush a card becomes a dashed pill, and the line beside it becomes dashed with a bar for a head](images/brush.gif)

Select a card or a line and press the brush.

- **Cards**: border (solid, dashed, dotted, none), alignment, and eight shapes such as a pill, a circle or a diamond.
- **Lines**: solid, dashed or dotted, and the arrow head.
- **Several at once**: a style goes to everything that is selected.
- **The lines of a selected card** light up. In the settings: all of them, only those going out, or none.

## New cards

Press *Use this size and style for new cards* in the brush, or set sizes, border and alignment in the settings. Cards you have stay as they are.

## Portals

![The canvas Headache shows the canvas Trigeminal neuralgia inside it. A card in it is clicked, and its own canvas opens at that card](images/portal.gif)

A portal shows a whole canvas inside a card. To make one, put a canvas on your canvas, select it and press the door in the bar above it.

- **Always up to date**: it changes as its own canvas does.
- **Click a card in it** and its canvas opens at that very card. A portal inside a portal works too: the smallest one under the pointer wins.
- **What is inside cannot be moved or edited** by accident. Links inside still work.
- **Lines** can run from your cards to cards inside a portal, if the canvas already has them. New ones cannot be drawn yet.
- **From afar** a portal shows its name.

In the settings you can choose click, double-click or Cmd/Ctrl-click, and whether it opens in a new tab. The command *Open the canvas behind the selected portal* does the same from the keyboard.

## Find a card

![The word nausea is typed into the search of a canvas of twelve causes of headache. Four cards stay bright, the others step back, and Enter goes from one to the next](images/find.gif)

Press Cmd/Ctrl + F on a canvas, or use the command *Find a card on this canvas*. Cards that do not match step back. Enter goes to the next one, Shift + Enter to the one before, Esc closes.

A link to a single card, `[[My canvas.canvas#card-id]]`, opens the canvas at that card.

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

A phone or tablet has no use for this, and the settings say so there: move the canvas with one finger and zoom with two.

## Properties

![A sheet unfolds in the corner of a canvas with its tags and related canvases. One is followed, then a tag is pressed and search lists the canvases that carry it](images/properties.gif)

The button in a canvas's top left corner unfolds a sheet with the canvas's properties. The same button folds it back. For a hotkey, use the command *Show or hide canvas properties*.

- **Links** open, and Cmd/Ctrl-hover previews them. **Tags** search your vault.
- **Long lists** show the first six values, then a button for the rest.
- **Empty properties** are left out unless you ask for them. You can also name properties to leave out.
- **When a canvas opens**, the sheet is as you last left it. You can make it always shown or always hidden instead.

The sheet is read-only. To change a property, use Obsidian's own *Properties view* in the sidebar.

**Everywhere else in Obsidian** the tags and properties of canvases count too: in search, the tag list, Bases (to read), the graph and the Properties view. They stand in the `metadata.frontmatter` part of the canvas file.

**When you rename a note** that canvases name in their properties, a message asks whether to update those canvases. You can set it to always or never.

## Keys

The faint **⌘** at the top of a canvas shows the keys that work at that moment, for these tools and for the canvas itself. Point at it to see them, or click to keep the list open. The tools have no hotkeys until you set them: the list leads you to Obsidian's page for that.

## From Advanced Canvas

Canvas Tools reads and writes styles, portals and properties in the same places in the file as [Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas), so your canvases need no conversion. While Advanced Canvas is on, the tools that do the same wait. Switch it off and restart Obsidian: they start, and take over the settings both have.

It does much less. There are no presentations, collapsible groups, floating lines, focus mode, path-finding lines, node templates or embeds of a single card. If you use those, keep Advanced Canvas.

## Settings

![The settings page: one card for each tool in three groups, with its switch and what it is set to](images/settings.jpg)

*Settings > Canvas Tools*. Each switch takes effect at once. Click a card for its options. *Back to the defaults* is at the end of them.

## What it changes

The tools change the open canvas, and Obsidian saves that as it saves a change by hand. The plugin itself writes a canvas file in one case: links in the properties of canvases that are not open, after you renamed a note, and only if you press *Update* or have set it to *Always*. The ruler and the eraser also keep copies. What was read of your canvases' properties is remembered on the device. Nothing goes online.

## Limits

- Canvas has no official programming interface for most of this, so an Obsidian update can break a tool. Switch it off and [report it](../../issues).
- Obsidian's *Rename property* for the whole vault leaves canvases out.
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
