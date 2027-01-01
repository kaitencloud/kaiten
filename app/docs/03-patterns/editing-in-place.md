# Editing in place

An object is created in a form and edited on its detail page, one field at a
time, where the field is shown. The Overview tab (or what stands for it) is the
edit screen: there is no Edit button, no `?mode=configure` dialog and no create
form reopened in an edit mode, whose steps and buttons belong to a creation.

The editors come from the [`inline-edit` functional](../../src/functionals/inline-edit/README.md):
the value keeps its read-only look in its `DetailCard.Row`, a hover shows a
pencil, a click opens a small popover. This page says how a feature wires them.

## What is edited in place

- **What the old edit dialog edited, and nothing more.** A field the API does
  not let change (a slug, a key, the code of a voucher) stays plain text. A
  field locked in some state (a published version, a redeemed voucher) is
  locked in the same state on the page.
- **Every field the card shows that the session may change.** A session without
  the right gets plain text: pass `disabled={!useCanPerform('<scope>')}`, with
  the scope the update needs (`customers.update`, `instance.update`).
- **A cell of a table may hold a field.** A row that has a property of its own
  and no page of its own (the role a Feature gives a flag it is linked to,
  `domains/feature-catalog/components/feature-flag-role-field.tsx`) edits
  it in its cell with an `InlineSelect`, saved at once as in a card, with the
  same Undo. A list in a cell opens under the value, no wider than its options
  (`align="start"` and a `contentClassName` on the field, not on the shared
  default): the list a card opens, at the end of its row and as wide as a
  searchable one, covers the column beside it. The editor opens over the row, a
  keyboard opens it with Enter and
  leaves it with Escape on the value, and the value is a button named by what
  it does ("Edit the role of Checkout banner"). A session without the right
  reads the property as text, and the row's actions column is not drawn for it.
- **What is not a field stays where it is.** A structured editor (a list of
  variants, targeting rules, the grants of a license) keeps its own place, a
  tab or a dialog of its own, opened by an action that names it.

## Wiring a card

The reference implementations are the Customer details card
(`features/customers/components/customer-detail/`) and the Overview of an
instance (`features/instances/components/instance-detail/tabs/overview/cards/`).

1. **A save that reports nothing.** A hook returns `(changes) => Promise<void>`
   and does not toast: the editor says the change was saved, offers Undo, and
   shows the API's reason when it fails. One error reporter per mutation (see
   [error handling](../02-conventions/error-handling.md)).

   ```ts
   // app/src/features/customers/hooks/use-save-customer-fields.ts (abridged)
   export function useSaveCustomerFields(customer: Customer): SaveCustomerFields {
     const { mutateAsync } = useMutation({
       mutationFn: saveCustomerOnFresh,
       onSuccess: (_saved, { customerSlug }) =>
         invalidateCustomerQueries(queryClient, customerSlug),
     });

     return useCallback(
       async (changes) => {
         const opened = customerToUpdateBody(customer);
         await mutateAsync({
           customerSlug: customer.slug!,
           edited: { ...opened, ...changes },
           opened,
         });
       },
       [customer, mutateAsync],
     );
   }
   ```

2. **A full `PUT` goes through the fresh write.** The object as the page shows
   it, restated as a body, is `opened`; the same body with the one change is
   `edited`. `save<Entity>OnFresh` reads the object again and applies only that
   change, so a field another tab changed meanwhile is kept (see
   [forms](./forms.md#updating-an-object-the-api-replaces-as-a-whole)). A
   `PATCH` sends the one field.

3. **One small component per field.** It renders `InlineText`, `InlineSelect`,
   `InlineDateRange` or `InlineEditPopover` with `value`, `renderValue`,
   `label` (what the trigger does: "Edit domain"), `fieldLabel` (the field:
   "Domain") and `onSave`. An empty optional value is drawn muted ("—", "Not
   set") and saved as the absence of the member.

4. **The rule of the creation form.** `validate` runs the field's schema from
   the creation form (`customerFormSchema.shape.domain`), whose messages are
   translation keys, so that both accept the same values and say the same
   thing.

5. **A change that moves the page.** A field that names another object the page
   reads by suspense (the customer or the license of an instance) loads that
   object before the save, so that the page does not fall back to its skeleton
   when it reads the saved value (`preloadInstanceRelatedData`).

6. **The title.** `EditableTitle` in the header renames through the same save.

## What goes away

- The Edit button of the header and its entry in the phone menu.
- The `mode` search parameter of the detail route and the dialog it showed.
- The edit branch of the create form: the entity prop, the update mutation,
  the edit title and button, the edit-only fields and notices. The form, its
  dialog and its mutations only create.
- An old edit address (`/customers/$customerSlug/edit`) stays as a redirect to
  the detail page, so that a link someone kept still lands where the object is
  edited.

## Tests

- **The save.** For each save, a test where the object changed on the server
  meanwhile (only the edited field is applied) and one where it was deleted
  meanwhile (nothing is written, the error comes back):
  `features/customers/hooks/__tests__/use-save-customer-fields.test.tsx`.
- **The card.** Open an editor by its description
  (`getByRole('button', { description: 'Edit domain' })`), type, press Enter,
  and check the request body and the toast:
  `features/customers/components/__tests__/customer-details-card.inline-edit.test.tsx`.
- **End to end.** The detail driver of the entity edits a field in place; the
  scenarios that proved an update (its body, a refusal, a reader session that
  sees no editor) keep proving it there.
