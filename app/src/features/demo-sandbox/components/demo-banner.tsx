import { Button } from '@/components/ui/button';
import { Link } from '@tanstack/react-router';
import { ArrowRight, FlaskConical, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDemoStatus } from '../hooks/use-demo-status';
import { useSeedOnOpen } from '../hooks/use-seed-on-open';
import { demoRefusalKey } from '../utils/demo-refusal';
import { demoStateOf } from '../utils/demo-state';

// Global, self-hiding warning strip for demo/sandbox organizations. Offers to
// seed demo data the first time (or, in an organization its customer asked for,
// does it at once), then points to Settings, where the sandbox's
// data is reset, and where a run that did not finish, or data deleted by hand, is
// explained and repaired.
export function DemoBanner() {
  const { t } = useTranslation();
  const { data } = useDemoStatus();
  const seedDemoData = useSeedOnOpen(data);

  if (!data?.is_demo) {
    return null;
  }

  const { running, failure, dataRemoved } = demoStateOf(
    data,
    seedDemoData.isPending ? 'seed' : undefined,
  );
  const inSettings = data.seeded || failure !== undefined || dataRemoved;

  // The seed nobody clicked for has nobody to read a toast: why it was refused
  // stays on screen. Until then there is no button to click instead.
  const refusal =
    data.seed_on_open && seedDemoData.isError
      ? demoRefusalKey(seedDemoData.error)
      : undefined;
  const isStarting = data.seed_on_open === true && !seedDemoData.isError;

  return (
    <div className="px-4 sm:px-6">
      <div
        role="status"
        className="border-warning/30 bg-warning-subtle text-warning-subtle-foreground flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-b-md border-x border-b px-2 py-1 text-sm"
      >
        <div className="flex items-center gap-2.5">
          <span className="bg-warning/15 flex size-6 shrink-0 items-center justify-center rounded-full">
            <FlaskConical className="size-3.5" />
          </span>
          <span className="font-medium">
            {t('Features.DemoSandbox.Banner.warning')}
          </span>
        </div>

        {running && (
          <span className="flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" />
            {running === 'reset'
              ? t('Features.DemoSandbox.Banner.resettingProgress')
              : t('Features.DemoSandbox.Banner.seedingProgress')}
          </span>
        )}
        {failure && (
          <span className="font-medium">
            {failure.operation === 'reset'
              ? t('Features.DemoSandbox.Banner.resetFailed')
              : t('Features.DemoSandbox.Banner.seedFailed')}
          </span>
        )}
        {dataRemoved && (
          <span className="font-medium">
            {t('Features.DemoSandbox.Banner.dataRemoved')}
          </span>
        )}
        {refusal && <span className="font-medium">{t(refusal)}</span>}
        {!running && !inSettings && !isStarting && (
          <Button size="sm" onClick={() => seedDemoData.mutate()}>
            {t('Features.DemoSandbox.Banner.seedButton')}
          </Button>
        )}
        {!running && inSettings && (
          <Button
            variant="link"
            size="sm"
            className="text-warning-subtle-foreground group h-auto gap-1 p-0 font-medium underline-offset-4"
            nativeButton={false}
            role="link"
            render={
              <Link to="/settings">
                {t('Features.DemoSandbox.Banner.manageLink')}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            }
          />
        )}
      </div>
    </div>
  );
}
