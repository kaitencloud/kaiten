import { createFileRoute } from '@tanstack/react-router';
import { DemoStatusPanel } from '../features/demo-status';

export const Route = createFileRoute('/settings/demo-status')({
  component: DemoStatusPanel,
});
