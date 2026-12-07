import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Invoice, InvoiceLine } from '@/api-client';
import { Button } from '@/components/ui/button';
import { InvoiceLineTypeBadge } from '@/domains/billing';
import { Page, PageActionsMenu, type PageMenuAction } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useExportLineReports } from '../../hooks';
import { getInvoiceTitle } from '../../utils/invoice-title';
import { ExportLineReportsButton } from './export-line-reports-button';

type LineDrilldownHeaderProps = {
  /** Whether the reports can be saved: not once the API no longer keeps them. */
  canExport: boolean;
  invoice: Invoice;
  line: InvoiceLine;
};

/**
 * The title of the usage behind a line: what the line bills, the invoice it is
 * on, a way back to that invoice, and the export of every report as a CSV. The
 * way back is a button as well as the trail above: below `md` the trail shows
 * only the level above, which is no page.
 */
export function LineDrilldownHeader({
  canExport,
  invoice,
  line,
}: LineDrilldownHeaderProps) {
  const { i18n, t } = useTranslation();
  const EntitlementIcon = dataModelIcons.entitlement;
  const navigate = useNavigate();
  const exportReports = useExportLineReports();
  const lineId = canExport ? line.id : undefined;
  // On a phone, the way back and the export sit in a menu at the end of the
  // title's line instead of a line of buttons of their own under it.
  const phoneActions: PageMenuAction[] = [
    {
      id: 'back',
      label: t('Pages.Billing.Invoices.Drilldown.backToInvoice'),
      icon: ArrowLeft,
      onSelect: () =>
        void navigate({
          to: '/invoices/$invoiceId',
          params: { invoiceId: invoice.id },
        }),
    },
    ...(lineId
      ? [
          {
            id: 'export',
            label: t('Pages.Billing.Invoices.Drilldown.export'),
            icon: Download,
            disabled: exportReports.isPending,
            onSelect: () =>
              exportReports.mutate({
                invoiceId: invoice.id,
                lineId,
                lineSeq: line.seq,
              }),
          },
        ]
      : []),
  ];

  return (
    <Page.Header>
      <Page.Leading>
        <Page.Icon>
          <EntitlementIcon className="size-8 text-primary-subtle-foreground" />
        </Page.Icon>
        <Page.Heading>
          <Page.TitleRow>
            <Page.Title>{line.label}</Page.Title>
            <InvoiceLineTypeBadge type={line.type} />
            <PageActionsMenu actions={phoneActions} />
          </Page.TitleRow>
          <Page.Subtitle>
            {t('Pages.Billing.Invoices.Drilldown.subtitle', {
              invoice: getInvoiceTitle(invoice, t, i18n.language),
            })}
          </Page.Subtitle>
        </Page.Heading>
      </Page.Leading>
      <Page.Actions className="max-md:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            nativeButton={false}
            role="link"
            render={
              <Link
                params={{ invoiceId: invoice.id }}
                to="/invoices/$invoiceId"
              >
                <ArrowLeft />
                {t('Pages.Billing.Invoices.Drilldown.backToInvoice')}
              </Link>
            }
            variant="outline"
          />
          {canExport && line.id ? (
            <ExportLineReportsButton
              invoiceId={invoice.id}
              lineId={line.id}
              lineSeq={line.seq}
            />
          ) : null}
        </div>
      </Page.Actions>
    </Page.Header>
  );
}
