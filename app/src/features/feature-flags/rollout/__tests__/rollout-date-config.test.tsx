import {
  afterEach,
  beforeEach,
  describe,
  it,
  expect,
  vi,
} from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RolloutDateConfig } from '..';
import type { Variant } from '@/api-client';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';

// Mock react-i18next: keys come back as they are, and the calendar of the
// default date picker reads the language.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

const mockVariants: Variant[] = [
  { name: 'variant_a', description: 'Variant A', value: 'a' },
  { name: 'variant_b', description: 'Variant B', value: 'b' },
];

const mockRenderTextField = ({
  value,
  onChange,
  label,
}: {
  value: number | string;
  onChange: (val: number | string) => void;
  label: string;
}) => (
  <div>
    <label>{label}</label>
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  </div>
);

const mockRenderSelectField = ({
  value,
  onChange,
  label,
  options,
}: {
  value: string;
  onChange: (val: string) => void;
  label: string;
  options: Variant[];
}) => {
  function renderOption(option: Variant) {
    return (
      <option key={option.name} value={option.name}>
        {option.name}
      </option>
    );
  }

  return (
    <div>
      <label>{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(renderOption)}
      </select>
    </div>
  );
};

type Rollout = Parameters<typeof RolloutDateConfig>[0]['value'];

function rollout(startPercentage: number, endPercentage: number): Rollout {
  return {
    start: {
      date: '2024-01-01T00:00:00Z',
      percentage: startPercentage,
      variant: 'variant_a',
    },
    end: {
      date: '2024-12-31T23:59:59Z',
      percentage: endPercentage,
      variant: 'variant_b',
    },
  };
}

describe('RolloutDateConfig', () => {
  describe('rendering', () => {
    it('should render start and end configuration sections', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(
        screen.getByText(
          'Features.Targeting.RolloutDateForm.startConfiguration',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Features.Targeting.RolloutDateForm.endConfiguration'),
      ).toBeInTheDocument();
    });

    it('should render start date, percentage, and variant fields', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(
        screen.getByText((content) =>
          content.includes('Features.Targeting.RolloutDateForm.startDate'),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText((content) =>
          content.includes(
            'Features.Targeting.RolloutDateForm.startPercentage',
          ),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Features.Targeting.RolloutDateForm.startVariant *'),
      ).toBeInTheDocument();
    });

    it('should render end date, percentage, and variant fields', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(
        screen.getByText((content) =>
          content.includes('Features.Targeting.RolloutDateForm.endDate'),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText((content) =>
          content.includes('Features.Targeting.RolloutDateForm.endPercentage'),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Features.Targeting.RolloutDateForm.endVariant *'),
      ).toBeInTheDocument();
    });

    it('should display percentage values correctly', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 25,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 75,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(screen.getByText('25%')).toBeInTheDocument();
      expect(screen.getByText('75%')).toBeInTheDocument();
    });

    it('should display errors when provided', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: { date: '', percentage: 0, variant: 'variant_a' },
            end: { date: '', percentage: 100, variant: 'variant_b' },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
          errors={{
            start: { date: 'Start date is required' },
            end: { date: 'End date is required' },
          }}
        />,
      );

      expect(screen.getByText('Start date is required')).toBeInTheDocument();
      expect(screen.getByText('End date is required')).toBeInTheDocument();
    });
  });

  describe('date configuration', () => {
    function renderWithTextDatePickers(onChange: (value: Rollout) => void) {
      const textDatePicker = ({
        value,
        onChange: onDateChange,
        label,
      }: {
        value: string;
        onChange: (val: string) => void;
        label: string;
      }) => (
        <input
          aria-label={label}
          type="text"
          value={value}
          onChange={(event) => onDateChange(event.target.value)}
        />
      );
      render(
        <RolloutDateConfig
          value={rollout(0, 100)}
          onChange={onChange}
          variants={mockVariants}
          renderSelectField={mockRenderSelectField}
          renderDatePicker={textDatePicker}
        />,
      );
    }

    it('changes only the start date when the start date is picked', () => {
      const onChange = vi.fn();
      renderWithTextDatePickers(onChange);

      fireEvent.change(
        screen.getByLabelText('Features.Targeting.RolloutDateForm.startDate'),
        { target: { value: '2024-02-01T00:00:00Z' } },
      );

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({
        ...rollout(0, 100),
        start: { ...rollout(0, 100).start, date: '2024-02-01T00:00:00Z' },
      });
    });

    it('changes only the end date when the end date is picked', () => {
      const onChange = vi.fn();
      renderWithTextDatePickers(onChange);

      fireEvent.change(
        screen.getByLabelText('Features.Targeting.RolloutDateForm.endDate'),
        { target: { value: '2025-01-31T23:59:59Z' } },
      );

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({
        ...rollout(0, 100),
        end: { ...rollout(0, 100).end, date: '2025-01-31T23:59:59Z' },
      });
    });
  });

  describe('percentage constraints', () => {
    it('should allow start and end percentages to be equal', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 50,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 50,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(screen.getAllByText('50%')).toHaveLength(2);
    });

    it('should handle percentage boundaries (0 and 100)', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(screen.getByText('0%')).toBeInTheDocument();
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

  });

  describe('variant selection', () => {
    it('should handle start variant changes', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      // Find start variant select
      const selects = screen.getAllByRole('combobox');
      expect(selects).toHaveLength(2);

      // Change start variant
      await user.selectOptions(selects[0], 'variant_b');

      // onChange should be called with new variant
      expect(onChange).toHaveBeenCalledWith({
        start: {
          date: '2024-01-01T00:00:00Z',
          percentage: 0,
          variant: 'variant_b',
        },
        end: {
          date: '2024-12-31T23:59:59Z',
          percentage: 100,
          variant: 'variant_b',
        },
      });
    });

    it('should handle end variant changes', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      // Find end variant select
      const selects = screen.getAllByRole('combobox');
      expect(selects).toHaveLength(2);

      // Change end variant
      await user.selectOptions(selects[1], 'variant_a');

      // onChange should be called with new variant
      expect(onChange).toHaveBeenCalledWith({
        start: {
          date: '2024-01-01T00:00:00Z',
          percentage: 0,
          variant: 'variant_a',
        },
        end: {
          date: '2024-12-31T23:59:59Z',
          percentage: 100,
          variant: 'variant_a',
        },
      });
    });

    it('should allow same variant for start and end', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_a',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      const selects = screen.getAllByRole('combobox');
      expect(selects).toHaveLength(2);
      expect(selects[0]).toHaveValue('variant_a');
      expect(selects[1]).toHaveValue('variant_a');
    });
  });

  describe('custom renderers', () => {
    it('should use custom date picker when provided', () => {
      const onChange = vi.fn();
      const customDatePicker = vi.fn(
        ({
          value,
          onChange,
          label,
        }: {
          value: string;
          onChange: (val: string) => void;
          label: string;
        }) => (
          <div>
            <label>{label} (Custom)</label>
            <input
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
          </div>
        ),
      );

      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
          renderDatePicker={customDatePicker}
        />,
      );

      expect(
        screen.getByText(
          'Features.Targeting.RolloutDateForm.startDate (Custom)',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Features.Targeting.RolloutDateForm.endDate (Custom)'),
      ).toBeInTheDocument();
    });

    it('should use default date picker when custom not provided', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 0,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 100,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      // Should render with default date picker
      expect(
        screen.getByText((content) =>
          content.includes('Features.Targeting.RolloutDateForm.startDate'),
        ),
      ).toBeInTheDocument();
    });
  });

  describe('edge cases', () => {
    it('should handle string percentage values', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: '50',
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: '100',
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      expect(screen.getByText('50%')).toBeInTheDocument();
      expect(screen.getByText('100%')).toBeInTheDocument();
    });

    it('should handle reversed percentages gracefully', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: {
              date: '2024-01-01T00:00:00Z',
              percentage: 80,
              variant: 'variant_a',
            },
            end: {
              date: '2024-12-31T23:59:59Z',
              percentage: 20,
              variant: 'variant_b',
            },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      // Should display values even if start > end
      expect(screen.getByText('80%')).toBeInTheDocument();
      expect(screen.getByText('20%')).toBeInTheDocument();
    });
  });

  describe('slider interactions', () => {
    async function focusSlider(index: 0 | 1) {
      const sliders = await screen.findAllByRole('slider');
      expect(sliders).toHaveLength(2);
      sliders[index].focus();
    }

    function renderRollout(
      onChange: (value: Rollout) => void,
      startPercentage: number,
      endPercentage: number,
    ) {
      render(
        <RolloutDateConfig
          value={rollout(startPercentage, endPercentage)}
          onChange={onChange}
          variants={mockVariants}
          renderSelectField={mockRenderSelectField}
        />,
      );
    }

    it('names each slider after the percentage it sets', async () => {
      renderRollout(vi.fn(), 10, 90);

      const [start, end] = await screen.findAllByRole('slider');

      expect(start).toHaveAccessibleName(
        'Features.Targeting.RolloutDateForm.startPercentage',
      );
      expect(end).toHaveAccessibleName(
        'Features.Targeting.RolloutDateForm.endPercentage',
      );
    });

    it('moves the start percentage and leaves the end percentage when the start stays below it', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderRollout(onChange, 30, 70);

      await focusSlider(0);
      await user.keyboard('{ArrowRight}');

      expect(onChange).toHaveBeenCalledWith(rollout(31, 70));
    });

    it('carries the end percentage along when the start percentage goes past it', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderRollout(onChange, 50, 60);

      await focusSlider(0);
      await user.keyboard('{End}');

      expect(onChange).toHaveBeenCalledWith(rollout(100, 100));
    });

    it('moves the end percentage and leaves the start percentage when the end stays above it', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderRollout(onChange, 30, 70);

      await focusSlider(1);
      await user.keyboard('{ArrowRight}');

      expect(onChange).toHaveBeenCalledWith(rollout(30, 71));
    });

    it('carries the start percentage along when the end percentage goes below it', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderRollout(onChange, 50, 60);

      await focusSlider(1);
      await user.keyboard('{Home}');

      expect(onChange).toHaveBeenCalledWith(rollout(0, 0));
    });
  });

  // The default picker holds an instant and the calendar a day of the zone of
  // the browser: `new Date(value)` going in, `toISOString()` coming out. The
  // instant a day makes is the local midnight of it, whichever zone that is.
  describe.each([
    { ...TEST_ZONES[0], midnightOf15th: '2024-01-14T10:00:00.000Z' },
    { ...TEST_ZONES[1], midnightOf15th: '2024-01-15T08:00:00.000Z' },
  ])('default date picker in $zone', ({ zone, utcMoment, midnightOf15th }) => {
    useTimeZone(zone, utcMoment);

    // A calendar opens on the month of today, whatever the date it holds: the
    // clock is set to a day of January 2024, and only the date is faked, so the
    // popover still opens and closes in real time.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2024-01-12T12:00:00.000Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function renderDefaultPickers(
      onChange: (value: Rollout) => void,
      startDate: string,
    ) {
      render(
        <RolloutDateConfig
          value={{
            ...rollout(0, 100),
            start: { ...rollout(0, 100).start, date: startDate },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderSelectField={mockRenderSelectField}
        />,
      );
    }

    // The two pickers are the first two buttons: the sliders and the selects
    // are not buttons.
    const startPicker = () => screen.getAllByRole('button')[0];

    it('hands the config the instant of the local midnight of the day picked, as an ISO string', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderDefaultPickers(onChange, '');

      await user.click(startPicker());
      const day = await waitFor(() => {
        const button = document.querySelector<HTMLElement>(
          'button[data-day="2024-01-15"]',
        );
        if (!button) {
          throw new Error('The calendar is not open on January 2024.');
        }
        return button;
      });
      await user.click(day);

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({
        ...rollout(0, 100),
        start: { ...rollout(0, 100).start, date: midnightOf15th },
      });
    });

    it('hands the config an empty date when the day picked is the one already chosen', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderDefaultPickers(onChange, midnightOf15th);

      await user.click(startPicker());
      const day = await waitFor(() => {
        const button = document.querySelector<HTMLElement>(
          'button[data-day="2024-01-15"]',
        );
        if (!button) {
          throw new Error('The calendar is not open on January 2024.');
        }
        return button;
      });
      await user.click(day);

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({
        ...rollout(0, 100),
        start: { ...rollout(0, 100).start, date: '' },
      });
    });

    it('shows the label of the field, not a date, while the date is empty', () => {
      renderDefaultPickers(vi.fn(), '');

      expect(startPicker()).toHaveTextContent(
        'Features.Targeting.RolloutDateForm.startDate',
      );
      expect(startPicker()).not.toHaveTextContent('2024');
    });

    it('shows the day of the instant it holds, in the zone of the browser', () => {
      renderDefaultPickers(vi.fn(), midnightOf15th);

      expect(startPicker()).toHaveTextContent('January 15, 2024');
    });
  });

  describe('date picker interactions', () => {
    it('should show the percentages when no date is set', () => {
      const onChange = vi.fn();
      render(
        <RolloutDateConfig
          value={{
            start: { date: '', percentage: 20, variant: 'variant_a' },
            end: { date: '', percentage: 80, variant: 'variant_b' },
          }}
          onChange={onChange}
          variants={mockVariants}
          renderTextField={mockRenderTextField}
          renderSelectField={mockRenderSelectField}
        />,
      );

      // Should render date pickers without errors
      expect(screen.getByText('20%')).toBeInTheDocument();
      expect(screen.getByText('80%')).toBeInTheDocument();
    });
  });
});
