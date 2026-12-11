import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { VoucherStatusBadge } from '@/domains/billing';
import { formatDateTime } from '@/lib/format-date';
import type { FlagReading } from '../logic/flag-signals';
import { grantingVouchers } from '../logic/flag-signals';
import { variantsServedBy } from '../rollout/logic/flag-serving';
import { FlagRuleLadder } from './flag-rule-ladder';
import { FlagSignalBadges } from './flag-signal-badges';
import { FlagEvaluationDisplay } from './flag-evaluation-display';

const TEXT = 'Pages.FeatureFlags.Attention.detail';
const utcDate = (value: string) =>
  formatDateTime(value, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });

function FlagVariantsReading({
  reading,
  vouchers,
}: {
  reading: FlagReading;
  vouchers?: Voucher[];
}) {
  const { t } = useTranslation();
  const { flag } = reading;
  const grants = grantingVouchers(flag, vouchers ?? []).filter(
    (voucher) => voucher.status === 'ACTIVE',
  );
  const renderVariant = (
    variant: NonNullable<typeof flag.variants>[number],
  ) => {
    const servedByDefault = variantsServedBy(flag.default_variant).includes(
      variant.name,
    );
    const rules = (flag.targetings ?? []).flatMap((rule, index) =>
      variantsServedBy(rule).includes(variant.name) ? [index + 1] : [],
    );
    const granting = grants.filter((voucher) =>
      voucher.flagGrants.some(
        (grant) =>
          grant.flagSlug === flag.slug && grant.variant === variant.name,
      ),
    );
    const renderRule = (position: number) => (
      <Badge key={position} variant="outline">
        {t(`${TEXT}.served`, { position })}
      </Badge>
    );
    const renderVoucher = (voucher: Voucher) => (
      <Badge key={voucher.id} variant="outline">
        {t(`${TEXT}.voucher`, { name: voucher.name })}
      </Badge>
    );
    return (
      <li
        className="min-w-0 space-y-1 rounded-md border p-3"
        key={variant.name}
      >
        <p className="font-medium">{variant.name}</p>
        {variant.description ? (
          <p className="text-xs text-muted-foreground">{variant.description}</p>
        ) : null}
        <p className="text-xs">{t(`${TEXT}.value`)}</p>
        <pre className="whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
          {JSON.stringify(variant.value, null, 2)}
        </pre>
        <div className="flex flex-wrap gap-1">
          {servedByDefault ? (
            <Badge variant="outline">{t(`${TEXT}.default`)}</Badge>
          ) : null}
          {rules.map(renderRule)}
          {granting.map(renderVoucher)}
          {!servedByDefault && !rules.length && !granting.length ? (
            <Badge variant="secondary">
              {t(`${TEXT}.${vouchers ? 'unused' : 'unknownUse'}`)}
            </Badge>
          ) : null}
        </div>
      </li>
    );
  };
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {(flag.variants ?? []).map(renderVariant)}
    </ul>
  );
}

function FlagVouchersReading({
  reading,
  vouchers,
}: {
  reading: FlagReading;
  vouchers: Voucher[];
}) {
  const { t } = useTranslation();
  const { flag } = reading;
  const renderVoucher = (voucher: Voucher) => {
    const renderGrant = (grant: Voucher['flagGrants'][number]) => (
      <li key={grant.variant}>
        <span>
          {t(`${TEXT}.grants`, { name: voucher.name, variant: grant.variant })}
        </span>
        {!(flag.variants ?? []).some(
          (variant) => variant.name === grant.variant,
        ) ? (
          <p>{t(`${TEXT}.unknown`)}</p>
        ) : null}
      </li>
    );
    return (
      <li className="space-y-2 rounded-md border p-3" key={voucher.id}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{voucher.name}</span>
          <VoucherStatusBadge voucher={voucher} />
        </div>
        <ul className="space-y-1 text-xs">
          {voucher.flagGrants
            .filter((grant) => grant.flagSlug === flag.slug)
            .map(renderGrant)}
        </ul>
        {voucher.startsAt ? (
          <p className="text-xs text-muted-foreground">
            {t(`${TEXT}.starts`, { date: utcDate(voucher.startsAt) })}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {voucher.expiresAt
            ? t(`${TEXT}.expires`, { date: utcDate(voucher.expiresAt) })
            : t(`${TEXT}.noEnd`)}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(`${TEXT}.redemptions`, { count: voucher.redemptionsCount })}
        </p>
        {!flag.enabled ? (
          <p className="text-xs">{t(`${TEXT}.ignored`)}</p>
        ) : null}
      </li>
    );
  };
  const granting = grantingVouchers(flag, vouchers);
  return granting.length ? (
    <section className="space-y-2">
      <h4 className="font-medium">{t(`${TEXT}.vouchers`)}</h4>
      <ul className="space-y-2">{granting.map(renderVoucher)}</ul>
    </section>
  ) : null;
}

export function FlagCardReading({
  reading,
  now,
  vouchers,
}: {
  reading: FlagReading;
  now: Date;
  vouchers?: Voucher[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="min-w-0 space-y-3">
      <FlagRuleLadder flag={reading.flag} now={now} />
      <FlagSignalBadges signals={reading.signals} reasons={reading.reasons} />
      <FlagEvaluationDisplay evaluation={reading.evaluation} />
      <Button
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        variant="ghost"
        size="sm"
      >
        <ChevronDown
          aria-hidden
          className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
        />
        {t(`${TEXT}.toggle`, { name: reading.flag.name })}
      </Button>
      {open ? (
        <section
          aria-label={t(`${TEXT}.region`, { name: reading.flag.name })}
          className="space-y-4 border-t pt-4"
          id={id}
        >
          <section className="space-y-2">
            <h4 className="font-medium">{t(`${TEXT}.rules`)}</h4>
            <FlagRuleLadder flag={reading.flag} now={now} expressions />
          </section>
          <section className="space-y-2">
            <h4 className="font-medium">{t(`${TEXT}.variants`)}</h4>
            <FlagVariantsReading reading={reading} vouchers={vouchers} />
          </section>
          {vouchers ? (
            <FlagVouchersReading reading={reading} vouchers={vouchers} />
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
