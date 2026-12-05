# Swarmpedia design (revision 39)

Taken from the final source: `src/styles.css` (tokens at the top, the "Revision 39 design layer" at the end),
`src/ProductPage.tsx`, `src/HomeViews.tsx`, `src/Home.tsx`, `src/App.tsx`. The aim: the top of every page reads like a
product page a newcomer understands; addresses and evidence sit one click away under "Under the hood".

## Colors

| Token | Value | Use |
| --- | --- | --- |
| `--color-bg` (`--gray-0`) | `#FFFFFF` | page, cards, tables, outlined buttons |
| `--color-bg-subtle` (`--gray-50`) | `#F6F7F9` | hover, pressed filters, screenshot placeholders |
| `--color-border` (`--gray-200`) | `#E3E5EA` | every 1px line: cards, chips, table rows, buttons |
| `--color-text` (`--gray-900`) | `#17181C` | text |
| `--color-text-secondary` (`--gray-500`) | `#5B616B` | quiet text (`.quiet`, table headers, row labels) |
| `--color-accent-solid` | `#5B21B6` | the one filled button per screen |
| `--green-50` / `--green-800` | `#E9F7EE` / `#146C36` | tone good, the Home card's Good to know strip, "New" chip |
| `--amber-50` / `--amber-800` | `#FFF6D6` / `#6E4A00` | tone care |
| `--gray-100` / `--gray-500` | `#ECEEF2` / `#5B616B` | tone open |
| `--color-accent-subtle` | `#F3EFFD` | icon tiles, card logo tile |

Proof, statement and claim keep their earlier ramps (green, blue, orange) on the Record tab.

## Typography

Inter, bundled locally (`src/assets/fonts/inter-latin-{400,600,700}-normal.woff2`, OFL, `LICENSE-Inter.txt`), weights
400, 600, 700. Body 16px / 1.5. Page title 30px bold (all widths). Section title 22px bold. Small text 14px. Chips and
table headers 12px. Addresses: the monospace stack at 13px. On the project page the one_line is 19px, the In plain
words sentence 18px and a Good to know sentence 17px, as the brief asks. Small text, numbers and table cells keep
`font-variant-numeric` from the existing `.num` rule.

## Spacing and layout

`--gap-section` 48px between sections, `--gap-inside` 20px inside a section, `--gap-item` 12px between small items.
`--page-max` 1180px; the reading column `--read-max` 760px; from 1024px (`64rem`) a 320px side column (`--side-w`) on the
right, sticky under the header. Below 1024px the side column sits under the page header, before the reading column.

## Components

- **Card** (`.card`, `.side-card`, `.rcard`, `.plain-row`, `.good-row`, `.folds`): white, 1px line, 16px corners, no shadow.
- **Chip** (`.chip`, `.cat-chip`): 12px, 1px line, pill. Filter chips are 44px tall; pressed = dark line on subtle fill.
- **Button** (`.btn`): 44px tall, outlined. `.btn-primary` is the only filled button on a screen: "Look it up" on
  Home, "Open the app" on a project page, "Look up a project" on How it works. Connect is outlined.
- **Table** (`.tbl` in `.table-box`): 14px, hairline between rows, 12px quiet header, left-aligned; the box scrolls
  sideways on its own. Used for All apps, Contracts and Tokens.
- **Address** (`AddrCell`): `0x1234…abcd` in 13px monospace with a copy button; the full address is its tooltip.
- **Status** (`StatusMark`): an 8px dot in a 24px focusable mark; its words show as a tooltip on hover and focus and are
  its accessible name.
- **Fold** (`details.fold`): Under the hood rows, closed by default, title plus a one-line quiet summary.
- **Tone icon**: 32px circle; green check (good), amber exclamation (care), grey question mark (open).

Shared app values (clean-up pass): the image card shows "In charge:" and "Built on:" lines (`.rcard-charge`, 14 px, grey
label), both from `appFacts` in `src/facts.ts`, and the "Needs a rebuild" chip (`.chip.chip-quiet.chip-rebuild`, dashed
border, secondary text). The Table row and the page's side column show the same values. The side column shows that
chip above its rows when the page is flagged. The logo on the card, the row and the page header comes from
`pictureLogoOf`.

## Screens

- **Header bar**: site name, search field "Search an app, contract, token or address", How it works (and
  Contributors), "Add an app" (outlined), Connect. Below 768px: name, search icon, menu (holding the links and Add an
  app), Connect.
- **Home**: heading and subtitle, the lookup bar (filled "Look it up"), Recently updated (six image cards, 16:10),
  then Apps, then What apps here are built on (cards that filter the list), below the list.
- **Home Apps block** (revision 47, `.home-list` in `src/styles.css`): the "Apps" heading and the grey count line share
  one baseline. Under it is one toolbar: filter chips on the left, then on the right "Sort by", its select and the
  Cards | Table | Map switch, all 36px tall on one centre line. The switch is 36px with 34px buttons inside its border,
  and is never narrower than its buttons (`flex: none`). The block's gaps are 48px from the search box to "Apps",
  16px to the toolbar, and 16px to the first card or the table box. On phones, the `.home` grid gap is 16px and the
  block adds 32px. While the list loads, the "Still reading the chain…" box keeps the list's space
  (`margin-bottom: calc(70vh - 160px)`), so the footer does not jump.
- **Project page (Overview)**: header (64px logo, name, 19px one_line, category and chain chips); side column;
  screenshots (up to three 16:10 thumbnails, 14px corners; a click opens the large viewer in a dialog); In plain
  words; Good to know; Latest activity; Under the hood; Related; About this page.

## Responsive behavior

Checked at 1280 and 390 (Playwright) and by the design probe at 320, 390 and 1440: no sideways scroll on Home, the
imd.fun page or How it works. Recently updated cards are `auto-fill, minmax(300px, 1fr)`. Good to know rows move their
button under the sentence below 600px. Wide tables scroll inside `.table-box`, which is `position: relative`, so
visually hidden labels inside it cannot widen the page. Home toolbar: below 900px the controls drop to their own row
under the chips (select left, switch right). Below 480px the switch buttons have 10px padding, and "Sort by" is hidden
visually but stays the select's accessible name.
