import {
  Archive,
  CalendarClock,
  CircleCheck,
  FlaskConical,
  Hourglass,
  type LucideIcon,
  TestTubeDiagonal,
} from 'lucide-react';
import type { FeatureStage } from '../logic';

type StageLook = {
  /** The tinted fill of the badge and the text that reads on it. */
  badge: string;
  /** The solid fill of a mark, which carries no text. */
  fill: string;
  Icon: LucideIcon;
};

// The one place where a stage gets its look, so that the six read the same wherever one
// is drawn. A stage is always a tinted fill, never an outline, and always an icon and a
// word: its colour alone says nothing. Classes are written out in full, for Tailwind only
// generates the ones it reads. Each text stays above 4.5:1 on the page, a card and a
// muted row, in both themes. ARCHIVED takes the lightest tint: its muted text falls under
// 4.5:1 on a muted row in the dark theme with a stronger one.
export const FEATURE_STAGE_LOOKS = {
  PLANNED: {
    badge: 'border-transparent bg-chart-5/15 text-foreground',
    fill: 'bg-chart-5',
    Icon: CalendarClock,
  },
  ALPHA: {
    badge: 'border-transparent bg-info-subtle text-info-subtle-foreground',
    fill: 'bg-info',
    Icon: FlaskConical,
  },
  BETA: {
    badge:
      'border-transparent bg-primary-subtle text-primary-subtle-foreground',
    fill: 'bg-chart-2',
    Icon: TestTubeDiagonal,
  },
  GA: {
    badge:
      'border-transparent bg-success-subtle text-success-subtle-foreground',
    fill: 'bg-success',
    Icon: CircleCheck,
  },
  DEPRECATED: {
    badge:
      'border-transparent bg-warning-subtle text-warning-subtle-foreground',
    fill: 'bg-warning',
    Icon: Hourglass,
  },
  ARCHIVED: {
    badge: 'border-transparent bg-muted-foreground/8 text-muted-foreground',
    fill: 'bg-muted-foreground/30',
    Icon: Archive,
  },
} as const satisfies Record<FeatureStage, StageLook>;
