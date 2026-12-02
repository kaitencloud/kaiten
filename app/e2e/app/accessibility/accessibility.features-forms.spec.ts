import { expect, test } from '../_support/app-test';
import { expectAccessibleInBothThemes } from '../_support/assertions/accessibility';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureCatalogModel } from '../feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// What is wrong with a field, said to a person who cannot see the field: the form that creates a
// Feature, the one that changes it and the dialog of a change of stage have no violation when a field
// is refused, in either theme, and each refusal is read with its field: the field says it is invalid
// and its description is the reason.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SSO = FEATURES.targetPostponedTwice;

test.describe('a field that is refused, in the dialogs of a Feature', () => {
  test('the form that creates a Feature has no violation with an error on its name, its slug and its year, and each error is read with its field', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    // The name has the focus as the dialog opens: leaving it empty is what is wrong with it.
    await form.slugField().fill('a');
    await form.slugField().blur();
    await form.choose(form.targetStageSelect(), 'Generally available');
    await form.yearField().fill('27');
    await form.yearField().blur();

    await expect(form.nameField()).toHaveAttribute('aria-invalid', 'true');
    await expect(form.nameField()).toHaveAccessibleDescription(
      /Enter a name\./,
    );
    await expect(form.slugField()).toHaveAttribute('aria-invalid', 'true');
    await expect(form.slugField()).toHaveAccessibleDescription(
      /A slug has 2 to 100 characters\./,
    );
    await expect(form.yearField()).toHaveAttribute('aria-invalid', 'true');
    await expect(form.yearField()).toHaveAccessibleDescription(
      /Enter a year with four digits, such as 2027\./,
    );
    await expect(form.submitButton('Create Feature')).toBeDisabled();
    await expectAccessibleInBothThemes(page);
  });

  test('the tags field says a tag it refuses as an alert, and is invalid until the text is edited', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.tagsInput().fill('Not valid');
    await form.tagsInput().press('Enter');

    // A refusal an alert says is read as it appears, with no need to look for it.
    await expect(
      form
        .dialog()
        .getByRole('alert')
        .filter({ hasText: 'is not a valid tag' }),
    ).toBeVisible();
    await expect(form.tagsInput()).toHaveAttribute('aria-invalid', 'true');
    await expect(form.tagsInput()).toHaveAccessibleDescription(
      /“not valid” is not a valid tag/,
    );
    await expectAccessibleInBothThemes(page);

    await form.tagsInput().press('Backspace');
    await expect(form.tagsInput()).not.toHaveAttribute('aria-invalid', 'true');
    await expect(form.dialog().getByRole('alert')).toHaveCount(0);
  });

  test('the form that changes a Feature has no violation with the refusal that no field is to blame for, which it says as an alert', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.ImmutableSlug',
      detail: "a Feature's slug is immutable",
      status: 422,
    });
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoEdit(SCHEDULED.slug, SCHEDULED.name);

    await form.nameField().fill('Scheduled reports (weekly)');
    await form.submitButton('Update Feature').click();

    await expect(form.dialog().getByRole('alert')).toContainText(
      'The slug of a feature cannot be changed.',
    );
    await expectAccessibleInBothThemes(page);
  });

  test('the dialog of a change of stage has no violation with a note that is too long, which its field reads as invalid with the reason', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    // The dialog names the Releases of the organization: their model is served beside the Features'.
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.changeStageButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();

    await lifecycle.stageChoice('Alpha').click();
    await lifecycle.stageNoteField().fill('n'.repeat(501));
    await lifecycle.stageNoteField().blur();

    await expect(lifecycle.stageNoteField()).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(lifecycle.stageNoteField()).toHaveAccessibleDescription(
      /A note has at most 500 characters\./,
    );
    await expect(lifecycle.saveStageButton()).toBeDisabled();
    await expectAccessibleInBothThemes(page);
  });

  test('the dialog of a change of stage has none with the note the API refuses, which it reads on the note', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.InvalidNote',
      detail: 'a note is 1 to 500 characters, and not blank',
      status: 422,
    });
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.changeStageButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();

    await lifecycle.moveTo('Alpha', { note: 'Why.' });

    await expect(lifecycle.stageNoteField()).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(lifecycle.stageNoteField()).toHaveAccessibleDescription(
      /a note is 1 to 500 characters, and not blank/,
    );
    await expect(lifecycle.stageNoteField()).toBeFocused();
    await expectAccessibleInBothThemes(page);
  });
});
