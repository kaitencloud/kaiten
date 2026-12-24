import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import type { FeatureWarning } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  archivedWithCarryingZones,
  archivedWithGrantedInstances,
} from '../../../../../e2e/app/_support/model/feature-catalog-rules';
import {
  renderStageDialog,
  saveButton,
  serveStageApi,
  stageChoice,
} from './feature-stage-test-support';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

useBillingTexts();

const EU = { name: 'EU production', slug: 'eu-production' };
const US = { name: 'US production', slug: 'us-production' };
const STAGING = { name: 'Staging', slug: 'staging' };

/** Archives in a dialog of the given language, and reads the warnings it then shows. */
async function archiveAndRead(
  warnings: FeatureWarning[],
  language: 'en' | 'fr' = 'en',
) {
  const words = {
    en: ['Archived', 'Change stage', 'Warnings'],
    fr: ['Archivée', 'Changer d’étape', 'Avertissements'],
  }[language];
  await testI18n.changeLanguage(language);
  try {
    const user = userEvent.setup();
    serveStageApi({ warnings });
    renderStageDialog();

    await user.click(stageChoice(words[0] as string));
    await user.click(
      language === 'en'
        ? saveButton()
        : screen.getByRole('button', { name: words[1] }),
    );

    const region = await screen.findByRole('region', { name: words[2] });

    return within(region)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
  } finally {
    await testI18n.changeLanguage('en');
  }
}

describe('the dialog that changes a stage, when the Feature is archived while deployment zones run a Release linked to it', () => {
  it.each([
    [
      [EU],
      '1 deployment zone currently runs a release linked to this feature: EU production.',
    ],
    [
      [EU, US],
      '2 deployment zones currently run a release linked to this feature: EU production and US production.',
    ],
    [
      [EU, STAGING, US],
      '3 deployment zones currently run a release linked to this feature: EU production, Staging, and US production.',
    ],
  ])(
    'names the zones it is given, in the console’s words: %#',
    async (zones, sentence) => {
      expect(
        await archiveAndRead([archivedWithCarryingZones(zones, true)]),
      ).toEqual([sentence]);
    },
  );

  it.each([
    [
      [EU],
      '1 deployment zone currently runs a release linked to this feature.',
    ],
    [
      [EU, US],
      '2 deployment zones currently run a release linked to this feature.',
    ],
  ])(
    'gives the number alone when the answer names none: %#',
    async (zones, sentence) => {
      expect(
        await archiveAndRead([archivedWithCarryingZones(zones, false)]),
      ).toEqual([sentence]);
      expect(screen.queryByText(/production/)).toBeNull();
    },
  );

  it('says it without a number when the warning comes with none', async () => {
    expect(
      await archiveAndRead([
        {
          code: 'ARCHIVED_WITH_CARRYING_ZONES',
          message: 'The API’s own sentence.',
        },
      ]),
    ).toEqual([
      'Deployment zones currently run a release linked to this feature.',
    ]);
  });

  it('shows the names as they are: a name that looks like a key or a placeholder is neither translated nor filled', async () => {
    expect(
      await archiveAndRead([
        archivedWithCarryingZones(
          [
            { name: '$t(Common.cancel)', slug: 'a' },
            { name: '{{count}} <b>', slug: 'b' },
          ],
          true,
        ),
      ]),
    ).toEqual([
      '2 deployment zones currently run a release linked to this feature: $t(Common.cancel) and {{count}} <b>.',
    ]);
  });

  it('shows it after the warning about the Instances, both in the order the API gave them', async () => {
    expect(
      await archiveAndRead([
        archivedWithGrantedInstances(3),
        archivedWithCarryingZones([EU, US], true),
        { code: 'FUTURE_CODE', message: 'The API noticed something else.' },
      ]),
    ).toEqual([
      '3 instances are still granted an entitlement this feature is linked to.',
      '2 deployment zones currently run a release linked to this feature: EU production and US production.',
      'The API noticed something else.',
    ]);
  });

  it.each([
    [
      [EU],
      true,
      '1 zone de déploiement exécute actuellement une release liée à cette fonctionnalité : EU production.',
    ],
    [
      [EU, STAGING, US],
      true,
      '3 zones de déploiement exécutent actuellement une release liée à cette fonctionnalité : EU production, Staging et US production.',
    ],
    [
      [EU],
      false,
      '1 zone de déploiement exécute actuellement une release liée à cette fonctionnalité.',
    ],
    [
      [EU, US],
      false,
      '2 zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
    ],
  ])('is told in French: %#', async (zones, readable, sentence) => {
    expect(
      await archiveAndRead(
        [archivedWithCarryingZones(zones, readable)],
        'fr',
      ),
    ).toEqual([sentence]);
  });
});
