import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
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

type StripeAppCallbackCardProps = {
  /** The way forward, beside the link to the connector, when there is one. */
  action?: ReactNode;
  children?: ReactNode;
  description?: string;
  icon: ReactNode;
  /** The words of the link to the connector's page. */
  linkLabel: string;
  testId: string;
  title: string;
};

/**
 * Where the callback ends when it does not open the connector by itself: what came of
 * Stripe's redirect, what can be done here, and the link to the connector's page, the
 * card's main way on unless an action is offered beside it.
 */
export function StripeAppCallbackCard({
  action,
  children,
  description,
  icon,
  linkLabel,
  testId,
  title,
}: StripeAppCallbackCardProps) {
  return (
    <div
      className="flex min-h-[400px] items-center justify-center p-4"
      data-testid={testId}
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            {icon}
            <CardTitle>{title}</CardTitle>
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
                {linkLabel}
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
