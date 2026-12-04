# ViiV design rules

Standing rules for how the app looks. Add to this when a fix turns out to be a rule.

## No frame clipping

A card, panel, dialog or button keeps its whole frame: its border, its rounded corners and its
shadow are never cut by a parent. If something looks like a box with a flat edge where a soft
shadow should fade, that is clipping.

- An `overflow-hidden` ancestor clips shadows and rings, not only content. Do not put one around
  something that has a shadow.
- When a clip is needed (a panel that slides open from nothing, a list that collapses), give the clip
  padding for the shadow on every side and take it back with an equal negative margin, so the layout
  does not move. See `ShipmentPanel` in `src/routes/orders.tsx`.
- Size that room to the shadow, not to a guess: a card's shadow reaches about 2.5rem below it and
  1.5rem to each side (more for `shadow-2xl`). Too little still leaves a flat edge, only smaller. The room is only for
  the shadow, so let clicks pass through it (`pointer-events: none`) and give the card itself
  `pointer-events: auto`.
- Check the bottom and the side next to a neighbour, where clipping shows first, and check the
  page in light and dark.

## One level

Things side by side are one level: the list and the panel beside it use the same card (`card-elevated`)
and the same shadow, falling below them, not a heavier shadow on the one that opened last.

## No colour without a source

Colour means something (a status, a warning, a brand). An element gets a colour only when it comes
from the data or from the design tokens, never to decorate.

## Phone forms follow iOS Settings

Grouped rows with the label on the left and the answer on the right, and choices in a bottom-sheet
picker. Build them from `src/components/ios-field.tsx`.

## Every Home section has a switch

A new section on Home ships with its own switch in Settings → Homepage.
