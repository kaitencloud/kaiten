import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { FlaskConical, LoaderCircle, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useDemoStatus } from '../hooks/use-demo-status';
import { useResetDemoData } from '../hooks/use-reset-demo';
import { useSeedDemoData } from '../hooks/use-seed-demo';
import { demoFailureReasonKey, demoStateOf } from '../utils/demo-state';

// Settings-page section for demo/sandbox organizations. Seeding a sandbox
// without a whole dataset is a safe action (there's nothing to lose yet), so it
// fires immediately; resetting permanently deletes the demo data (customers,
// licenses, entitlements, instances, and everything kaiten cascades from an
// instance — usage history included), so it goes behind a confirm dialog. Seed
// and reset are two distinct endpoints (POST /demo/seed, POST /demo/reset) —
// not the same call twice. After a run that did not finish, both are offered:
// either one clears what it left. So are they once demo data was deleted by hand,
// which put the organization back on the free plan.
export function DemoSettingsCard() {
  const { t } = useTranslation();
  const { data } = useDemoStatus();
  const seedDemoData = useSeedDemoData();
  const resetDemoData = useResetDemoData();

  if (!data?.is_demo) {
    return null;
  }

  const asked = seedDemoData.isPending
    ? 'seed'
    : resetDemoData.isPending
      ? 'reset'
      : undefined;
  const { running, failure, dataRemoved, canSeed, canReset } = demoStateOf(
    data,
    asked,
  );
  const busy = running !== undefined;
  // During a run, the button of that run only, disabled.
  const showSeed = running ? running === 'seed' : canSeed;
  const showReset = running ? running === 'reset' : canReset;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <FlaskConical className="size-5 text-primary-subtle-foreground" />
            <div className="space-y-1">
              <CardTitle>{t('Pages.Settings.Demo.title')}</CardTitle>
              <CardDescription>
                {t('Pages.Settings.Demo.description')}
              </CardDescription>
              {running && (
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  {running === 'reset'
                    ? t('Pages.Settings.Demo.resettingProgress')
                    : t('Pages.Settings.Demo.seedingProgress')}
                </p>
              )}
              {dataRemoved && (
                <div role="status" className="space-y-1 text-sm">
                  <p className="text-destructive-subtle-foreground">
                    {t('Pages.Settings.Demo.DataRemoved.message')}
                  </p>
                  <p className="text-muted-foreground">
                    {t('Pages.Settings.Demo.DataRemoved.recovery')}
                  </p>
                </div>
              )}
              {failure && (
                <div role="status" className="space-y-1 text-sm">
                  <p className="text-destructive-subtle-foreground">
                    {failure.operation === 'reset'
                      ? t('Pages.Settings.Demo.Failure.reset')
                      : t('Pages.Settings.Demo.Failure.seed')}{' '}
                    {t(demoFailureReasonKey(failure.reason))}
                  </p>
                  {canSeed && canReset && (
                    <p className="text-muted-foreground">
                      {t('Pages.Settings.Demo.Failure.recovery')}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {showReset && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <Button variant="outline" className="gap-2" disabled={busy}>
                      {busy ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <RotateCcw className="size-4" />
                      )}
                      {t('Pages.Settings.Demo.resetButton')}
                    </Button>
                  }
                />
                <AlertDialogContent size="sm">
                  <AlertDialogHeader>
                    <AlertDialogMedia className="bg-destructive/10 text-destructive-subtle-foreground dark:bg-destructive/20 dark:text-destructive-subtle-foreground">
                      <RotateCcw className="size-5" />
                    </AlertDialogMedia>
                    <AlertDialogTitle>
                      {t('Pages.Settings.Demo.ResetDialog.title')}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {t('Pages.Settings.Demo.ResetDialog.description')}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel variant="outline">
                      {t('Common.cancel')}
                    </AlertDialogCancel>
                    <AlertDialogClose
                      render={
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => resetDemoData.mutate()}
                        >
                          {t('Pages.Settings.Demo.ResetDialog.confirmButton')}
                        </AlertDialogAction>
                      }
                    />
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {showSeed && (
              <Button
                className="gap-2"
                disabled={busy}
                onClick={() => seedDemoData.mutate()}
              >
                {busy && <LoaderCircle className="size-4 animate-spin" />}
                {failure || dataRemoved
                  ? t('Pages.Settings.Demo.seedAgainButton')
                  : t('Pages.Settings.Demo.seedButton')}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
    </Card>
  );
}
