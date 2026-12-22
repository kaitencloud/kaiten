/**
 * The address of a page the payment provider hosts (the invoice a customer pays on,
 * its PDF), when it is safe to put in a link: an absolute https address. The
 * console renders what the API sent each time and keeps none of it, but a link is
 * followed, and a provider's data is not the console's to trust: an address that
 * is not https, or not an address at all (`javascript:`, a relative path, text),
 * is no link.
 */
export function getSafeProviderUrl(
  url: string | null | undefined,
): string | undefined {
  if (!url) {
    return undefined;
  }
  try {
    const parsed = new URL(url);

    return parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * An address of Stripe's dashboard, for a path of it (`/test/invoices/in_…`, or `/` for
 * its home). One Dashboard login may reach several accounts, and a path alone opens in
 * whichever is current: given the account the connection reaches (an OAuth connection
 * names it), the address goes through that account's own entry,
 * `/b/<account>?destination=<path>`, the form Stripe's own messages use, as the API's
 * links to its objects do. An identifier that is not an account's is not put in an
 * address, and the path alone is the link.
 */
export function getStripeDashboardUrl(
  path: string,
  accountId?: string,
): string {
  if (accountId && /^acct_\w+$/.test(accountId)) {
    return `https://dashboard.stripe.com/b/${accountId}?${new URLSearchParams({ destination: path })}`;
  }

  return `https://dashboard.stripe.com${path === '/' ? '' : path}`;
}

/**
 * The page of an invoice in Stripe's dashboard, where a credit note is made, in the mode
 * the connection reaches (`livemode`) and, when it names it, in its account
 * (`accountId`, see `getStripeDashboardUrl`). The dashboard keeps the test and the live
 * data apart, and a link to the wrong one finds nothing, so a mode that is not known
 * gives no link; neither does an identifier that is not an invoice's, which is not put
 * in an address.
 */
export function getStripeInvoiceDashboardUrl(
  livemode: boolean | null | undefined,
  externalInvoiceId: string | null | undefined,
  accountId?: string,
): string | undefined {
  if (typeof livemode !== 'boolean' || !externalInvoiceId) {
    return undefined;
  }
  if (!/^in_\w+$/.test(externalInvoiceId)) {
    return undefined;
  }

  return getStripeDashboardUrl(
    `${livemode ? '' : '/test'}/invoices/${externalInvoiceId}`,
    accountId,
  );
}
