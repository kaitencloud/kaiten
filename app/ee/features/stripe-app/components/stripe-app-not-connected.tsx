import { Link } from '@tanstack/react-router';
import { PlugZap } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { STRIPE_CONNECTOR_ROUTE_ID } from '@/domains/billing';

type StripeAppNotConnectedProps = {
  /** The way forward, beside the way back, when there is one. */
  action?: ReactNode;
  children?: ReactNode;
  description?: string;
};

/**
 * Stripe was not connected: why, what can be done here, and the way back to the
 * connector, to start again.
 */
export function StripeAppNotConnected({
  action,
  children,
  description,
}: StripeAppNotConnectedProps) {
  const { t } = useTranslation();

  return (
    <div
      className="flex min-h-[400px] items-center justify-center p-4"
      data-testid="stripe-app-not-connected"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <PlugZap className="size-5 text-muted-foreground" />
            <CardTitle>{t('Cloud.StripeApp.Callback.title')}</CardTitle>
          </div>
          {description ? (
            <CardDescription>{description}</CardDescription>
          ) : null}
        </CardHeader>
        {children ? (
          <CardContent className="space-y-3">{children}</CardContent>
        ) : null}
        <CardFooter className="flex-wrap gap-2">
          <Button
            nativeButton={false}
            render={
              <Link
                params={{ connectorId: STRIPE_CONNECTOR_ROUTE_ID }}
                replace
                to="/integrations/connectors/$connectorId"
              >
                {t('Cloud.StripeApp.Callback.back')}
              </Link>
            }
            role="link"
            variant={action ? 'outline' : 'default'}
          />
          {action}
        </CardFooter>
      </Card>
    </div>
  );
}
