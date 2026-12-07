import type { Voucher } from '@/api-client';
import { VoucherStatusBadge, VoucherTypeBadge } from '@/domains/billing';
import { Page, PageActionsMenu } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useVoucherMenuActions } from '../actions/use-voucher-menu-actions';
import { VoucherActions } from '../actions/voucher-actions';
import { VoucherHeaderCode } from './voucher-header-code';

type VoucherDetailHeaderProps = {
  voucher: Voucher;
};

/**
 * The name of a voucher, with its state and its kind where they are read first, its code
 * under them and the actions its stored state offers. The header stays in place while the
 * cards scroll under it, so that a long page keeps its actions in reach.
 */
export function VoucherDetailHeader({ voucher }: VoucherDetailHeaderProps) {
  const VoucherIcon = dataModelIcons.voucher;
  const menuActions = useVoucherMenuActions(voucher);

  return (
    <Page.Header>
      <Page.Leading>
        <Page.Icon>
          <VoucherIcon className="size-8 text-primary-subtle-foreground" />
        </Page.Icon>
        <Page.Heading>
          <Page.TitleRow>
            <Page.Title>{voucher.name}</Page.Title>
            <VoucherStatusBadge voucher={voucher} />
            <VoucherTypeBadge type={voucher.voucherType} />
            {/* On a phone the actions sit in a menu at the end of the title's
                line instead of a line of buttons of their own under it. */}
            <PageActionsMenu actions={menuActions} />
          </Page.TitleRow>
          <VoucherHeaderCode voucher={voucher} />
        </Page.Heading>
      </Page.Leading>
      <Page.Actions className="max-md:hidden">
        <VoucherActions voucher={voucher} />
      </Page.Actions>
    </Page.Header>
  );
}
