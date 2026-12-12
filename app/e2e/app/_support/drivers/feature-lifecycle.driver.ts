import { expect, type Locator, type Page } from '@playwright/test';
import { FeatureCatalogDriver } from './feature-catalog.driver';

/** The words the controls of the lifecycle carry, which a driver finds them by. */
type LifecycleLabels = {
  archive: string;
  changeStage: string;
  /** What starts the name of the change of stage of a row: the Feature's name follows. */
  changeStageOf: string;
  /** The delete of the page and of the confirmation, and what starts the name of the delete of a row. */
  delete: string;
  done: string;
  newStage: string;
  /** What the Release field holds while it names none. */
  noRelease: string;
  note: string;
  release: string;
  warnings: string;
};

const LABELS = {
  en: {
    archive: 'Archive',
    changeStage: 'Change stage',
    changeStageOf: 'Change stage of',
    delete: 'Delete',
    done: 'Done',
    newStage: 'New stage',
    noRelease: 'None',
    note: 'Note',
    release: 'Release',
    warnings: 'Warnings',
  },
  fr: {
    archive: 'Archiver',
    changeStage: 'Changer d’étape',
    changeStageOf: 'Changer l’étape de',
    delete: 'Supprimer',
    done: 'Terminé',
    newStage: 'Nouvelle étape',
    noRelease: 'Aucune',
    note: 'Note',
    release: 'Release',
    warnings: 'Avertissements',
  },
} satisfies Record<string, LifecycleLabels>;

/** The language of the console a driver reads the lifecycle in. */
export type LifecycleLanguage = keyof typeof LABELS;

/**
 * What a session that may write a Feature does to move it through its life: change its stage
 * from its page or from its row, archive it, and delete it. The dialog of a change of stage
 * opens over the page or the list and has no address of its own, and a delete is confirmed
 * in a dialog first. The controls are found by their words, in English unless the driver is
 * built for another language of the console.
 */
export class FeatureLifecycleDriver {
  private readonly catalog: FeatureCatalogDriver;
  private readonly labels: LifecycleLabels;

  constructor(
    private readonly page: Page,
    language: LifecycleLanguage = 'en',
  ) {
    this.catalog = new FeatureCatalogDriver(page);
    this.labels = LABELS[language];
  }

  /** The button, in the header of the page of a Feature, that opens the dialog of a change of stage. */
  changeStageButton(): Locator {
    return this.catalog
      .header()
      .getByRole('button', { name: this.labels.changeStage });
  }

  /** The button that opens the same dialog with Archived chosen: offered while the Feature cannot be deleted. */
  archiveButton(): Locator {
    return this.catalog
      .header()
      .getByRole('button', { name: this.labels.archive });
  }

  /** The button that deletes the Feature after a confirmation: offered while the API says it can be. */
  deleteButton(): Locator {
    return this.catalog
      .header()
      .getByRole('button', { name: this.labels.delete });
  }

  /** The change of stage of a row: an icon, named by the Feature it moves. */
  rowChangeStageButton(name: string): Locator {
    return this.catalog.row(name).getByRole('button', {
      name: `${this.labels.changeStageOf} ${name}`,
    });
  }

  /** The delete of a row: an icon, named by the Feature it deletes, there while it can be deleted. */
  rowDeleteButton(name: string): Locator {
    return this.catalog.row(name).getByRole('button', {
      disabled: false,
      name: `${this.labels.delete} ${name}`,
    });
  }

  /**
   * What stands where the delete of a row would, for a Feature that cannot be deleted: a disabled
   * button named by the Feature as the delete is, whose tooltip says why, once for a Feature that
   * left Planned and once for an archived one.
   */
  rowDeleteForbidden(name: string): Locator {
    return this.catalog.row(name).getByRole('button', {
      disabled: true,
      name: `${this.labels.delete} ${name}`,
    });
  }

  /**
   * Reads the delete of a row that is not offered: the button is disabled and named by the
   * Feature, and its accessible description is the reason, so that a screen reader hears why with
   * the name and not only when a tooltip is shown. The tooltip is the same words for a pointer and
   * a keyboard, and is read where a spec shows it.
   */
  async expectRowDeleteForbidden(name: string, reason: string) {
    const forbidden = this.rowDeleteForbidden(name);

    await expect(forbidden).toBeDisabled();
    await expect(forbidden).toHaveAccessibleDescription(reason);
  }

  /** The dialog of a change of stage, which a button opens over the page or the list and which has no address. */
  stageDialog(): Locator {
    return this.page.getByRole('dialog', { name: this.labels.changeStage });
  }

  /** Opens the dialog of a change of stage from the header of the page of a Feature, and waits for it. */
  async openStageDialog() {
    await this.changeStageButton().click();
    await expect(this.stageDialog()).toBeVisible();
  }

  async expectStageDialogOpen() {
    await expect(this.stageDialog()).toBeVisible();
    await expect(this.stageGroup()).toBeVisible();
  }

  async expectStageDialogClosed() {
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  /** The six stages to choose from, a group named for the choice. */
  stageGroup(): Locator {
    return this.stageDialog().getByRole('group', {
      name: this.labels.newStage,
    });
  }

  /**
   * One of the six stages of the dialog, by its label. A choice is named by all it shows, its
   * label first: the one the Feature is at goes on with "Current stage".
   */
  stageChoice(label: string): Locator {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    return this.stageGroup().getByRole('button', {
      name: new RegExp(`^${escaped}(\\s|$)`),
    });
  }

  /** The Release field once the Releases are read: a button named by the field and what it holds. */
  releaseField(holds = this.labels.noRelease): Locator {
    return this.stageDialog().getByRole('button', {
      name: `${this.labels.release} ${holds}`,
    });
  }

  /** What stands where the Release field would when there is nothing to pick in it. */
  releaseUnavailable(): Locator {
    return this.stageDialog().getByTestId('stage-release');
  }

  /** Picks a Release by its version, in the list that opens in a layer of its own. */
  async chooseRelease(version: string) {
    await this.releaseField().click();
    await this.page.getByRole('option', { exact: true, name: version }).click();
  }

  stageNoteField(): Locator {
    return this.stageDialog().getByLabel(this.labels.note);
  }

  /** The button that sends the change of stage. */
  saveStageButton(): Locator {
    return this.stageDialog().getByRole('button', {
      name: this.labels.changeStage,
    });
  }

  /** What a change that raised warnings leaves in the dialog: the stage it moved to, and what was noticed. */
  stageResult(): Locator {
    return this.stageDialog().getByRole('status');
  }

  stageWarnings(): Locator {
    return this.stageDialog().getByRole('region', {
      name: this.labels.warnings,
    });
  }

  doneButton(): Locator {
    return this.stageDialog().getByRole('button', { name: this.labels.done });
  }

  /** The confirmation that comes before a delete. */
  deleteDialog(): Locator {
    return this.page.getByRole('alertdialog');
  }

  /** Confirms the delete in its dialog. */
  async confirmDelete() {
    await this.deleteDialog()
      .getByRole('button', { name: this.labels.delete })
      .click();
  }

  /**
   * Moves the Feature in the dialog that is open: chooses the stage, names the Release and
   * types the note when they are given, and sends it. It does not wait for what follows.
   */
  async moveTo(
    stage: string,
    { note, release }: { note?: string; release?: string } = {},
  ) {
    await this.stageChoice(stage).click();
    if (release) {
      await this.chooseRelease(release);
    }
    if (note) {
      await this.stageNoteField().fill(note);
    }
    await this.saveStageButton().click();
  }
}
