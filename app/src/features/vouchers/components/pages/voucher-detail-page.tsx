import { useSuspenseQuery } from '@tanstack/react-query';
import { DetailEntityLayout } from '@/functionals/detail-entity-layout';
import { useVoucherReferences } from '../../hooks/use-voucher-references';
import { voucherQueryOptions } from '../../queries';
import { VoucherDetailHeader } from '../detail/voucher-detail-header';
import { VoucherDetailsCard } from '../detail/voucher-details-card';
import { VoucherOfferCard } from '../detail/voucher-offer-card';
import { VoucherRedemptionsCard } from '../detail/voucher-redemptions-card';

type VoucherDetailPageProps = {
  voucherId: string;
};

/**
 * One voucher: its code in the header, what it does in plain language and its details side
 * by side, of one height, and what was redeemed of it, with the actions its state offers.
 * The page reads the voucher as the API stores it and reads it again after every action;
 * the state it shows is the stored one, and nothing is added up. The code is shown in the
 * header, to the sessions that may read vouchers, and nowhere in the address. What a
 * published voucher lets change is edited in place in its Details card.
 */
export function VoucherDetailPage({ voucherId }: VoucherDetailPageProps) {
  const { data: voucher } = useSuspenseQuery(voucherQueryOptions(voucherId));
  const references = useVoucherReferences();

  return (
    <DetailEntityLayout>
      <DetailEntityLayout.Top>
        <VoucherDetailHeader voucher={voucher} />
      </DetailEntityLayout.Top>
      <DetailEntityLayout.Body>
        {/* The page scrolls here. A draft or an archived voucher has nothing in it to
            focus, so a keyboard reaches the rest only by focusing the region. */}
        <DetailEntityLayout.Content
          aria-label={voucher.name}
          className="space-y-4 rounded-md pt-1 pb-6 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 lg:space-y-6"
          role="region"
          tabIndex={0}
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
            <VoucherOfferCard names={references.names} voucher={voucher} />
            <VoucherDetailsCard voucher={voucher} />
          </div>
          <VoucherRedemptionsCard voucher={voucher} />
        </DetailEntityLayout.Content>
      </DetailEntityLayout.Body>
    </DetailEntityLayout>
  );
}
