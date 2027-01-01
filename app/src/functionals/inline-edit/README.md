# Inline edit

In-place editing of the values of a detail page. The value keeps its read-only
look and its place in its `DetailCard.Row`; a hover shows a pencil, and a click
opens a small popover with the editor. Nothing around the value moves, so a card
that can be edited reads as it does when it cannot.

It replaces, on the Overview tab of an entity, the dialog that edited the whole
entity: each field is changed where it is shown and saved on its own. The
creation of an entity keeps its form.

## Editors

| Export | Edits | Saved |
| --- | --- | --- |
| `InlineText` | A text: an input, or a textarea with `multiline` | Enter (⌘/Ctrl + Enter for a textarea), the Save button, or a click outside with a valid change |
| `InlineNumber` | A number on a `NumberInput`; an emptied field is `null` (no maximum, no trial), `description` says under the field what it means | Enter, the Save button, or a click outside with a valid change |
| `InlineSelect` | One choice among options; `searchPlaceholder` adds a search box (on `ComboboxPanel`), `allowCustomValue` accepts a typed value | At the first click on an option |
| `InlineDateRange` | A period: two bounds pick which one the one calendar edits; `showExtendShortcuts` adds +1 month and +1 year to the end | Apply, or a click outside with a valid change |
| `InlineEditPopover` | Anything else: the root the four above are built on, with a render prop that receives `value`, `commit`, `cancel` and `setDismissHandler` | When the editor calls `commit` |

Escape always discards. An editor never saves a value that is unchanged.

## Props they share

| Prop | Meaning |
| --- | --- |
| `value`, `renderValue(value)` | The persisted value and its read-only rendering, also shown while a new value saves |
| `onSave(next, previous)` | Saves. It rejects on failure. |
| `label` | What the trigger does ("Edit customer"): its description and its tooltip |
| `fieldLabel` | The name of the field ("Customer"): the title of the editor, the name of its list, and the toast that confirms a save |
| `disabled` | The value is drawn as plain text, with no trigger: a session that may not edit it |
| `undoable` | The toast that confirms a save offers to put the previous value back. Default `true` |
| `variant` | `value` (the value is the trigger), `icon` (a pencil beside the value is the trigger, so the value can stay a link) or `bare` (no pencil, for a badge) |
| `iconPosition`, `align` | Where the pencil sits (`start` for a right-aligned row) and how the popover aligns |

## What the editor does around the save

- **Optimistic.** The popover closes at once; the new value shows with a spinner
  until `onSave` settles, then a check for a moment.
- **Success.** A toast says the change was saved and offers **Undo**, which saves
  the previous value back, as the status of an instance does: a value applies at
  the first click, so it is confirmed afterwards rather than before.
- **Failure.** The editor shows the API's reason (`getApiErrorMessage`) and puts
  the previous value back, as `EditableTitle` does. The write it is given reports
  nothing itself: a mutation with an `onError` toast would show the error twice
  (see [error handling](../../../docs/02-conventions/error-handling.md)).
- **A full `PUT`.** `onSave` changes one member of an object the API replaces
  as a whole: it goes through the entity's `save<Entity>OnFresh`, with the
  object as shown as `opened` and the same object with the one change as
  `edited` (see [forms](../../../docs/03-patterns/forms.md#updating-an-object-the-api-replaces-as-a-whole)).

## Accessibility

The trigger is named by the value it shows and described by `label`, as
`EditableTitle` is: a screen reader says "Acme Corp, button, Change customer",
and the visible text is in the name (WCAG 2.5.3). The `icon` variant has no
visible text, so `label` names its button. The editor's field is labelled by
`fieldLabel`.

## Layout

The pencil and the hover tint are drawn outside the box of the value (an
absolutely placed icon and a pseudo-element), so that the value keeps the width
its row measures. `DetailCard.Row` carries `group/detail-row`, which shows the
pencil when the row is hovered; a value outside a row can sit in an element with
that class.

`bare` marks hover with the muted tint of the other two variants, drawn as a
background and a ring around the value, with no pencil. No hover fades the value
itself: an opacity lowers the contrast of its text.

## Where it is used

The Overview tabs of the detail pages: see the README of each feature.
