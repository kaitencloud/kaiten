# `functionals/page`

The primitives that structure a page: a compound `Page` component for the page
header and layout, and an in-place editable title.

Import from `@/functionals/page`. The rules that apply to every functional are in
[functionals.md](../../../docs/01-architecture/functionals.md).

## `Page`

`Page` is a compound component. The root takes `className` and `layout`
(`'default'` or `'scroll'`).

| Part                                           | Role                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Page.Header`                                  | Section holding the title and the actions. Side by side from `sm`, stacked below                                                                              |
| `Page.Leading`, `Page.Icon`, `Page.Heading`    | Left side of the header: icon and text block                                                                                                                  |
| `Page.TitleRow`, `Page.Title`, `Page.Subtitle` | Title (`h1`), subtitle, and a row for a title with badges beside it                                                                                           |
| `Page.Actions`                                 | Right side of the header                                                                                                                                      |
| `Page.IconHeading`                             | Icon, title and subtitle in one part. Props: `icon`, `title`, `subtitle`, `size` (`sm`, `md`, `lg`, `xl`, default `xl`). At `xl` the title is the page's `h1` |
| `Page.Divider`                                 | A horizontal rule                                                                                                                                             |
| `Page.Fixed`, `Page.Scroll`                    | The fixed and the scrolling section of a `layout="scroll"` page                                                                                               |

### Layouts

- `layout="default"`: the root carries the horizontal gutter (`px-4 sm:px-6`).
  The page scrolls inside the `<main>` of the root layout, or handles its own
  scroll (list pages do it through `DataTable` with `bodyScrollable`).
- `layout="scroll"`: a fixed header and a scrollable body, with the scrollbar at
  the edge of the page. The root carries no gutter; it moves into the sections:
  `Page.Fixed` for what stays in place (header, tabs, stats) and the inner content
  of `Page.Scroll`, a full-width `ScrollArea` (`contentClassName` styles its inner
  wrapper). The pattern and its reasons are in
  [page-scrolling.md](../../../docs/03-patterns/page-scrolling.md).

```tsx
// app/src/features/notifications/components/notification-preferences-content.tsx (abridged)
<Page layout="scroll">
  <Page.Fixed>
    <Page.Header>…</Page.Header>
  </Page.Fixed>

  <Page.Scroll className="mt-4">…</Page.Scroll>
</Page>
```

A header with an editable title, from a detail page:

```tsx
// app/src/features/customers/components/customer-detail/customer-detail-header.tsx (abridged)
<Page.Header>
  <Page.IconHeading
    icon={dataModelIcons.customer}
    title={
      <EditableTitle
        value={customer.name}
        onSave={handleRename}
        label={t('Pages.Customers.Detail.editName', 'Edit name')}
      />
    }
    size="xl"
  />
  <Page.Actions>…</Page.Actions>
</Page.Header>
```

## `PageActionsMenu`

On a screen narrower than `md` (768 px), the actions of a detail page's header
sit behind one "⋯" button at the right of the app's top bar, instead of a
line of buttons of their own under the title: always in the same place,
whatever the title and its badges take. The shell keeps a slot there
(`PageActionsSlot`, inside `PageActionsSlotProvider`, in `routes/__root.tsx`)
and the menu renders into it through a portal, wherever the page puts it;
without a slot (a story, a test) it renders where it is. The page keeps its
buttons in `Page.Actions` and hides them below `md`
(`className="max-md:hidden"`); from `md` the menu is gone.

Each action is `{ id, label, icon?, destructive?, disabled?, hint?, confirm?,
onSelect }`, built from the same guards and words as the page's buttons.
`onSelect` runs once the menu has closed and given the focus back to its
button, so a dialog it opens keeps the focus. With `confirm` (title,
description, cancel and confirm labels) the menu asks first, in a dialog of
its own: drawn as `DeleteConfirmationDialog` for a destructive action, in the
default tone otherwise (Publish). `hint` is a line under the label, for the
reason an action is disabled. An action whose dialog is more than a
confirmation (Stripe's disconnect, which stays open on a refusal) is opened
from `onSelect`, controlled by the page. With no action it renders nothing.

The instance, release, deployment zone, feature flag, customer, voucher,
invoice line and Stripe and Attio connector pages use it. The invoice page keeps
its own "Actions" menu below `sm`; the license, add-on and entitlement pages
have no header actions.

## `EditableTitle`

A title that turns into an input when clicked. It saves on Enter or blur and
cancels on Escape; after Enter or Escape the focus goes back to the title, unless
the person has moved it elsewhere meanwhile.

The title is the button, so the button, and the heading it stands in, is named by
the title (`Acme Corp`) and described by `label` (`Edit name`), which is also the
`title` attribute of the button and the name of the input.

| Prop                         | Meaning                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `value`                      | The persisted value                                                                                                   |
| `onSave(value)`              | Persists the new value; it should throw on failure. A failure shows an error toast and restores the old value         |
| `label`                      | What the button does: its description and its tooltip, and the name of the input. The name of the button is the title |
| `minLength`                  | Minimum trimmed length to save. Default 1                                                                             |
| `disabled`                   | Not editable: the title is drawn as plain text, with no button (a session that may not rename)                        |
| `className`, `textClassName` | Styling; `textClassName` applies to the label and the input                                                           |

Use it inside a `Page.Title` or `Page.IconHeading` title slot so it inherits the
header layout.
