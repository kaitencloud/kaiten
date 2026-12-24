import { useEffect, useRef } from 'react';
import type { DemoStatus } from '../types';
import { useSeedDemoData } from './use-seed-demo';

/**
 * The seed of the banner, started without a click at the first opening of a demo
 * organization its customer asked for (`seed_on_open`). Once per mount: the
 * service stops asking for it as soon as a run has started, and a refusal is
 * shown rather than tried again.
 */
export function useSeedOnOpen(status: DemoStatus | undefined) {
  const seedDemoData = useSeedDemoData();
  const { mutate } = seedDemoData;
  const isAsked = useRef(false);
  const isDue = status?.is_demo === true && status.seed_on_open === true;

  useEffect(() => {
    if (!isDue || isAsked.current) {
      return;
    }
    isAsked.current = true;
    mutate();
  }, [isDue, mutate]);

  return seedDemoData;
}
