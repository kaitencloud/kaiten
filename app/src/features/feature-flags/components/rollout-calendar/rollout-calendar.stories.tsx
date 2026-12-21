import type { Meta, StoryObj } from '@storybook/react-vite';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { FeatureFlagList } from '../feature-flag-list';
import { flag, FLAGS, NOW } from '@/test-fixtures/rollout-fixtures';

function InteractiveCalendar(args: Parameters<typeof FeatureFlagList>[0]) {
  const [viewMode, onViewModeChange] = useState(args.viewMode);
  const [rolloutState, onRolloutStateChange] = useState(args.rolloutState);
  return <div className="h-screen p-4"><FeatureFlagList {...args} viewMode={viewMode} onViewModeChange={onViewModeChange} rolloutState={rolloutState} onRolloutStateChange={onRolloutStateChange} /></div>;
}
function CalendarExample(args: Parameters<typeof FeatureFlagList>[0]) {
  const [router] = useState(() => createRouter({ history: createMemoryHistory({ initialEntries: ['/'] }), routeTree: createRootRoute({ component: () => <InteractiveCalendar {...args} /> }) }));
  return <RouterProvider router={router} />;
}
const meta = {
  title: 'Features/FeatureFlags/RolloutCalendar',
  component: FeatureFlagList,
  render: CalendarExample,
  parameters: { layout: 'fullscreen' },
  args: { featureFlags: FLAGS, viewMode: 'calendar', now: NOW, onViewModeChange: () => {}, range: '30d', onRangeChange: () => {}, onSignalChange: () => {} },
} satisfies Meta<typeof FeatureFlagList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Mixed: Story = {};
export const Running: Story = { args: { rolloutState: 'running' } };
export const Disabled: Story = { args: { featureFlags: [FLAGS[6]!] } };
export const NoDatedRollout: Story = { args: { featureFlags: [flag('static', null)] } };
export const EmptyState: Story = { args: { featureFlags: [FLAGS[0]!], rolloutState: 'scheduled' } };
export const Narrow: Story = { parameters: { viewport: { options: { phone: { name: 'Phone', styles: { width: '390px', height: '844px' } } } } }, globals: { viewport: { value: 'phone', isRotated: false } } };
