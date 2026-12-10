import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The values of a detail page edited in place (`src/functionals/inline-edit`).
 * A value is a button described by what it does ("Edit domain", "Change
 * customer"), which is also its tooltip; an icon trigger ("Change license") is
 * named by it. A click opens a popover named the same, with the editor: a text
 * saves on Enter (⌘/Ctrl + Enter for a long text), a list on the option picked,
 * a period on Apply. Escape drops the draft. A session that may not edit gets
 * the value as plain text, with no button.
 *
 * `scope` keeps a trigger apart from another control with the same tooltip: the
 * title of the page is edited in place too, and is described "Edit name" as the
 * name in the card of the details is.
 */
export class InlineEditDriver {
  constructor(
    private readonly page: Page,
    private readonly scope: Locator = page.locator('main'),
  ) {}

  /** The button that opens the editor of a value, by what it does. */
  trigger(label: string): Locator {
    return this.scope
      .getByRole('button')
      .and(this.page.getByTitle(label, { exact: true }));
  }

  /** The popover of the editor, named as its trigger. */
  editor(label: string): Locator {
    return this.page.getByRole('dialog', { name: label });
  }

  async open(label: string): Promise<Locator> {
    await this.trigger(label).click();
    const editor = this.editor(label);
    await expect(editor).toBeVisible();

    return editor;
  }

  /** Replaces a text and saves it with the keyboard, as a person does. */
  async editText(
    label: string,
    value: string,
    { multiline = false }: { multiline?: boolean } = {},
  ) {
    const editor = await this.open(label);
    const field = editor.getByRole('textbox');

    await field.fill(value);
    await field.press(multiline ? 'ControlOrMeta+Enter' : 'Enter');
    await expect(editor).toBeHidden();
  }

  /** Types a draft in the editor of a text and leaves it open. */
  async typeDraft(label: string, value: string) {
    const editor = await this.open(label);

    await editor.getByRole('textbox').fill(value);
  }

  /** Drops what the editor holds with Escape. */
  async discard(label: string) {
    await this.page.keyboard.press('Escape');
    await expect(this.editor(label)).toBeHidden();
  }

  /**
   * Picks an option of a list, which saves it. A short list draws its options
   * as pressed buttons in a group, a searchable one as options of a listbox.
   */
  async choose(label: string, option: string) {
    const editor = await this.open(label);

    await editor
      .getByRole('option', { name: option, exact: true })
      .or(
        editor
          .getByRole('group')
          .getByRole('button', { name: option, exact: true }),
      )
      .click();
    await expect(editor).toBeHidden();
  }

  /**
   * Opens the editor of a value that the editor draws with fields of its own
   * (`setFields` fills them in it) and saves it with its Save button.
   */
  async editAndSave(
    label: string,
    setFields: (editor: Locator) => Promise<void>,
    submit = 'Save',
  ) {
    const editor = await this.open(label);

    await setFields(editor);
    await editor.getByRole('button', { name: submit, exact: true }).click();
    await expect(editor).toBeHidden();
  }
}
