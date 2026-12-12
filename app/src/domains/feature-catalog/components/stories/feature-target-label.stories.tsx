import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { FEATURE_STAGES } from '../../logic';
import { FeatureTargetLabel } from '../feature-target-label';
import { expectLightTheme } from './expect-light-theme';

const meta = {
  title: 'Domains/FeatureCatalog/FeatureTargetLabel',
  component: FeatureTargetLabel,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { target: { period: '2027-Q1', stage: 'GA' } },
} satisfies Meta<typeof FeatureTargetLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

const SHAPES = [
  { period: '2028', stage: 'PLANNED' },
  { period: '2027-H2', stage: 'ALPHA' },
  { period: '2027-Q3', stage: 'BETA' },
  { period: '2027-03', stage: 'GA' },
] as const;

// The four shapes of a period, each aimed at a stage, as the API spells them and as the
// label writes them.
export const PeriodShapes: Story = {
  render: () => (
    <div className="grid max-w-md grid-cols-[6rem_auto] items-center gap-x-6 gap-y-4">
      <span className="text-xs text-muted-foreground">Period</span>
      <span className="text-xs text-muted-foreground">Target</span>
      {SHAPES.map((target) => (
        <div className="contents" key={target.period}>
          <span className="font-mono text-xs text-muted-foreground">
            {target.period}
          </span>
          <FeatureTargetLabel target={target} />
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const written = {
      '2028': '2028',
      '2027-H2': 'H2 2027',
      '2027-Q3': 'Q3 2027',
      '2027-03': 'March 2027',
    };

    await canvas.findByText('March 2027');
    for (const [period, text] of Object.entries(written)) {
      const label = canvasElement.querySelector(
        `[data-target-period="${period}"]`,
      );

      await expect(label).toHaveTextContent(text);
    }
    await expect(canvas.getByText('Planned')).toHaveAttribute(
      'data-stage',
      'PLANNED',
    );
    await expect(canvas.getByText('Generally available')).toHaveAttribute(
      'data-stage',
      'GA',
    );
  },
};

// A Feature that promises nothing says so, and no stage or date is made up for it.
export const NoTarget: Story = {
  args: { target: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('No target'),
    ).toBeVisible();
    await expect(canvasElement.querySelector('[data-stage]')).toBeNull();
  },
};

// The longest stage name with the longest month name, in a cell too narrow for both on one
// line: the period goes under the badge and neither is cut.
export const LongStageWithMonth: Story = {
  args: { target: { period: '2027-09', stage: 'GA' } },
  render: (args) => (
    <div className="w-44 rounded-md border bg-card p-3">
      <FeatureTargetLabel {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByText('Generally available');
    const period = canvas.getByText('September 2027');

    await expect(badge).toBeVisible();
    await expect(period).toBeVisible();
    await expect(badge.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      period.getBoundingClientRect().top,
    );
  },
};

// The target of a Feature may name any stage, the one it already is at included.
export const EveryStageAimedAt: Story = {
  render: () => (
    <ul className="grid gap-3">
      {FEATURE_STAGES.map((stage) => (
        <li key={stage}>
          <FeatureTargetLabel target={{ period: '2027-Q4', stage }} />
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findAllByText('Q4 2027'),
    ).toHaveLength(FEATURE_STAGES.length);
  },
};

// The storybook runs in the dark theme: the six badges of a target in the light one.
export const EveryStageAimedAtLight: Story = {
  ...EveryStageAimedAt,
  globals: { theme: 'light' },
  play: async (context) => {
    await expectLightTheme();
    await EveryStageAimedAt.play?.(context);
  },
};
