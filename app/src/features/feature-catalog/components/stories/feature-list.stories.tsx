import type { Meta, StoryObj } from '@storybook/react-vite';
import { Suspense } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { handleListFeatures } from '@/api-client/msw.gen';
import { onePage } from '@/test-fixtures/storybook-handlers';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeaturesPageContent } from '../list/features-page-content';
import { LIST_FEATURES } from './feature-story-data';

const meta = {
  title: 'Features/FeatureCatalog/List',
  parameters: {
    layout: 'fullscreen',
    msw: { handlers: [handleListFeatures(onePage(LIST_FEATURES))] },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The list page fills its parent, which holds the height the table scrolls in.
const renderList = () => (
  <StorybookRouter initialEntries={['/catalog/features']}>
    <div className="h-[720px]">
      <Suspense fallback={null}>
        <FeaturesPageContent />
      </Suspense>
    </div>
  </StorybookRouter>
);

const listedNames = (canvas: ReturnType<typeof within>) =>
  canvas
    .getAllByRole('row')
    .slice(1)
    .map(
      (row: HTMLElement) =>
        row.querySelector('a[data-row-link] p')?.textContent?.trim(),
    );

// Every Feature of the organization, newest created first: its slug under its name, its
// stage as a badge, the stage and period its target aims at, its tags and its two dates.
export const Loaded: Story = {
  render: renderList,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const sso = await canvas.findByRole('link', { name: /Single sign-on/ });
    await expect(sso).toHaveAttribute('href', '/catalog/features/single-sign-on');
    await expect(within(sso).getByText('single-sign-on')).toBeVisible();
    const row = sso.closest('tr') as HTMLElement;
    await expect(within(row).getByText('Beta')).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    await expect(row).toHaveTextContent('Q2 2026');
    await expect(canvas.getAllByText('No target')[0]).toBeVisible();
    await expect(listedNames(canvas)[0]).toBe('Scheduled reports');
  },
};

// A name of ninety-seven characters wraps in its column, and twenty tags are two chips and "+18".
export const LongNameAndManyTags: Story = {
  render: renderList,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const row = (
      await canvas.findByRole('link', { name: /Role-based access control/ })
    ).closest('tr') as HTMLElement;
    await expect(within(row).getByText('+18', { exact: false })).toBeInTheDocument();
    await expect(row).toHaveTextContent('role-based-access-control');
  },
};

// A column sorts the list: the targets by where their period ends, the Features with none last.
export const SortedByTarget: Story = {
  render: renderList,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('table');

    await userEvent.click(
      within(canvas.getByRole('columnheader', { name: 'Target' })).getByRole('button'),
    );

    await expect(listedNames(canvas).slice(0, 4)).toEqual([
      'Saved views',
      'Single sign-on',
      expect.stringMatching(/^Role-based access control/),
      'AI summaries',
    ]);
  },
};

export const EmptyOrganization: Story = {
  parameters: { msw: { handlers: [handleListFeatures(onePage([]))] } },
  render: renderList,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('features-empty')).toHaveTextContent(
      'No feature yet',
    );
    await expect(canvas.queryByRole('table')).toBeNull();
  },
};

export const NoResult: Story = {
  render: renderList,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.type(await canvas.findByPlaceholderText('Name or slug'), 'nothing like this');

    await expect(await canvas.findByTestId('features-filtered-empty')).toHaveTextContent(
      'No feature matches',
    );
    await expect(canvas.getByRole('button', { name: 'Clear the filters' })).toBeVisible();
  },
};
