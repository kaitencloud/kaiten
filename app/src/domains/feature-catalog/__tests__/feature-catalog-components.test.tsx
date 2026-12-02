import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  FEATURE_STAGES,
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
  useFeaturePeriodFormatter,
} from '..';

describe('the components of the feature catalogue', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
    testI18n.addResourceBundle('fr', 'translation', fr, true, true);
  });

  afterEach(async () => {
    cleanup();
    await testI18n.changeLanguage('en');
  });

  describe('FeatureStageBadge', () => {
    it.each([
      ['PLANNED', 'Planned'],
      ['ALPHA', 'Alpha'],
      ['BETA', 'Beta'],
      ['GA', 'Generally available'],
      ['DEPRECATED', 'Deprecated'],
      ['ARCHIVED', 'Archived'],
    ] as const)(
      'names %s as %s and says its stage for a test',
      (stage, label) => {
        render(<FeatureStageBadge stage={stage} />);

        expect(screen.getByText(label)).toHaveAttribute('data-stage', stage);
      },
    );

    it('names a stage in French when the console is in French', async () => {
      await act(() => testI18n.changeLanguage('fr'));
      render(<FeatureStageBadge stage="GA" />);

      expect(screen.getByText('Disponible')).toHaveAttribute(
        'data-stage',
        'GA',
      );
      expect(screen.queryByText('Generally available')).toBeNull();
    });

    it('draws one icon for each stage, hidden from assistive technology, beside its name', () => {
      for (const stage of FEATURE_STAGES) {
        const { container, unmount } = render(
          <FeatureStageBadge stage={stage} />,
        );
        const icons = container.querySelectorAll('svg');

        expect(icons).toHaveLength(1);
        expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
        unmount();
      }
    });

    it('draws nothing for a stage that is not there, rather than invent one', () => {
      const { container } = render(<FeatureStageBadge stage={undefined} />);

      expect(container).toBeEmptyDOMElement();
    });

    it('draws a stage this build does not know as a neutral badge with the API word', () => {
      // The contract closes the enum today: a later API could send a seventh stage.
      render(<FeatureStageBadge stage={'SUNSET' as unknown as 'GA'} />);

      const badge = screen.getByText('SUNSET');
      expect(badge).toHaveAttribute('data-stage', 'SUNSET');
      expect(badge.querySelector('svg')).toBeNull();
    });

    it('takes the classes of its caller after its own', () => {
      render(<FeatureStageBadge className="ml-4" stage="BETA" />);

      expect(screen.getByText('Beta')).toHaveClass('ml-4');
    });
  });

  describe('FeatureStageMark', () => {
    it('is decoration: hidden from assistive technology, with no text', () => {
      const { container } = render(<FeatureStageMark stage="GA" />);
      const mark = container.firstElementChild;

      expect(mark).toHaveAttribute('aria-hidden', 'true');
      expect(mark).toHaveAttribute('data-stage-mark', 'GA');
      expect(mark).toBeEmptyDOMElement();
    });

    it('takes the size of its caller over its own', () => {
      const { container } = render(
        <FeatureStageMark className="size-3" stage="PLANNED" />,
      );

      expect(container.firstElementChild).toHaveClass('size-3');
      expect(container.firstElementChild).not.toHaveClass('size-2.5');
    });
  });

  describe('FeatureTargetLabel', () => {
    it('draws the stage aimed at and the period, written in the language of the console', () => {
      const { container } = render(
        <FeatureTargetLabel target={{ period: '2027-Q1', stage: 'GA' }} />,
      );

      expect(screen.getByText('Generally available')).toHaveAttribute(
        'data-stage',
        'GA',
      );
      expect(screen.getByText('Q1 2027')).toBeVisible();
      // The whole label says its target, for a test that does not read the words.
      expect(container.firstElementChild).toHaveAttribute(
        'data-target-stage',
        'GA',
      );
      expect(container.firstElementChild).toHaveAttribute(
        'data-target-period',
        '2027-Q1',
      );
    });

    it.each([
      ['2027', '2027'],
      ['2027-H2', 'H2 2027'],
      ['2027-Q4', 'Q4 2027'],
      ['2027-03', 'March 2027'],
    ])('writes the period %s as %s', (period, text) => {
      render(<FeatureTargetLabel target={{ period, stage: 'BETA' }} />);

      expect(screen.getByText(text)).toBeVisible();
    });

    it('reads in French when the console is in French', async () => {
      await act(() => testI18n.changeLanguage('fr'));
      render(
        <FeatureTargetLabel target={{ period: '2027-H1', stage: 'GA' }} />,
      );

      expect(screen.getByText('Disponible')).toBeVisible();
      expect(screen.getByText('S1 2027')).toBeVisible();
    });

    it('prints a period it does not know as it is', () => {
      render(
        <FeatureTargetLabel target={{ period: '2027-W9', stage: 'GA' }} />,
      );

      expect(screen.getByText('2027-W9')).toBeVisible();
    });

    it('says there is no target, and draws no stage, for a Feature with none', () => {
      const { container, rerender } = render(
        <FeatureTargetLabel target={undefined} />,
      );

      expect(screen.getByText('No target')).toBeVisible();
      expect(container.querySelector('[data-stage]')).toBeNull();

      rerender(<FeatureTargetLabel target={null} />);

      expect(screen.getByText('No target')).toBeVisible();
    });

    it('says there is no target in French', async () => {
      await act(() => testI18n.changeLanguage('fr'));
      render(<FeatureTargetLabel target={undefined} />);

      expect(screen.getByText('Sans cible')).toBeVisible();
    });
  });

  describe('useFeaturePeriodFormatter', () => {
    it('writes a period in the language of the console and follows it when it changes', async () => {
      const { result } = renderHook(() => useFeaturePeriodFormatter());
      const inEnglish = result.current;

      expect(inEnglish('2027-Q1')).toBe('Q1 2027');
      expect(inEnglish('2027-03')).toBe('March 2027');
      expect(inEnglish('soon')).toBe('soon');

      await act(() => testI18n.changeLanguage('fr'));

      expect(result.current).not.toBe(inEnglish);
      expect(result.current('2027-Q1')).toBe('T1 2027');
      expect(result.current('2027-03')).toBe('mars 2027');
    });

    it('stays the same function while the language does not change', () => {
      const { rerender, result } = renderHook(() =>
        useFeaturePeriodFormatter(),
      );
      const first = result.current;

      rerender();

      expect(result.current).toBe(first);
    });
  });
});
