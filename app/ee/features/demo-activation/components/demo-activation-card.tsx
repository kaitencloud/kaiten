import { ExternalLink, FlaskConical, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { DemoActivation } from '../demo-activation.api';
import {
  useCreateDemoActivation,
  useDemoActivation,
} from '../hooks/use-demo-activation';

/** The tour of the demo data, screen by screen. */
export const DEMO_DOCS_URL =
  'https://docs.kaiten.sh/docs/get-started/console-tour';

/** What there is of the demo organization, and how to open it. */
function Standing({ state, name, elsewhere }: DemoActivation) {
  const { t } = useTranslation();

  if (state === 'creating') {
    return (
      <p
        className="flex items-start gap-1.5 text-sm text-muted-foreground"
        role="status"
      >
        <LoaderCircle className="mt-0.5 size-3.5 shrink-0 animate-spin" />
        {t('Cloud.DemoActivation.creating', { name })}
      </p>
    );
  }
  if (state !== 'ready') {
    return null;
  }

  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">{name}</p>
      {/* The console has no address of its own for an organization: the
          switcher of its header is how a person goes from one to another. */}
      <p className="text-muted-foreground">
        {elsewhere
          ? t('Cloud.DemoActivation.openElsewhere')
          : t('Cloud.DemoActivation.open')}
      </p>
    </div>
  );
}

/**
 * Settings' way to a demo organization: one per customer, filled with the demo
 * data at its first opening. It renders nothing in an organization that is a demo
 * itself, whose card is the shared demo sandbox's, nor where the deployment does
 * not offer it.
 */
export function DemoActivationCard() {
  const { t } = useTranslation();
  const { data } = useDemoActivation();
  const creation = useCreateDemoActivation({
    onError: () => toast.error(t('Cloud.DemoActivation.failed')),
  });

  if (!data || data.state === 'unavailable') {
    return null;
  }

  return (
    <Card data-testid="demo-activation">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <FlaskConical className="size-5 shrink-0 text-primary-subtle-foreground" />
            <div className="space-y-2">
              <div className="space-y-1">
                <CardTitle>{t('Cloud.DemoActivation.title')}</CardTitle>
                <CardDescription>
                  {t('Cloud.DemoActivation.description')}
                </CardDescription>
              </div>
              <Standing {...data} />
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            <Button
              nativeButton={false}
              render={
                <a
                  href={DEMO_DOCS_URL}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t('Cloud.DemoActivation.docs')}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              }
              role="link"
              variant="outline"
            />
            {data.state === 'none' ? (
              <Button
                disabled={creation.isPending}
                onClick={() => creation.mutate()}
                type="button"
              >
                {creation.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : null}
                {t('Cloud.DemoActivation.create')}
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>
    </Card>
  );
}
