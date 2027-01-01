import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { BetaStageLabel } from '..';

describe('BetaStageLabel', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
    testI18n.addResourceBundle('fr', 'translation', fr, true, true);
  });

  afterEach(async () => {
    cleanup();
    await testI18n.changeLanguage('en');
  });

  it.each([
    ['none', 'Not a beta'],
    ['private_beta', 'Private beta'],
    ['public_beta', 'Public beta'],
    ['open_beta', 'Open beta'],
  ])('names the stage %s as %s', (stage, label) => {
    render(<BetaStageLabel stage={stage} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('names a stage in French when the console is in French', async () => {
    await act(() => testI18n.changeLanguage('fr'));
    render(<BetaStageLabel stage="private_beta" />);

    expect(screen.getByText('Bêta privée')).toBeInTheDocument();
  });

  it('shows a stage of the organization own as it is written', () => {
    render(<BetaStageLabel stage="early_access" />);

    expect(screen.getByText('early_access')).toBeInTheDocument();
  });
});
