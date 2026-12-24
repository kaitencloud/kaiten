/**
 * What the cards of a Feature's links to its flags, its entitlements and its Releases have in
 * common: which links are live, in what order they are drawn, whether the objects a link can be
 * made to were read, and what the card offers for linking one.
 */

/** A link, whatever it names, as far as ending goes. */
type EndableLink = { endedAt: string | null };

/** A link that has not ended. */
export const isLiveLink = (link: EndableLink): boolean => link.endedAt === null;

/** The links with the live ones first, each kind in the order the API gave it. */
export function liveLinksFirst<T extends EndableLink>(
  links: readonly T[],
): T[] {
  return [...links.filter(isLiveLink), ...links.filter((l) => !isLiveLink(l))];
}

/**
 * Where the read of the objects a link can be made to stands. `needsScope`: the session may not
 * read them, so none is asked for. `loading` and `failed` are the read on its way and refused.
 * `ready`: they are here, there may be none.
 */
export type OrganizationReadState =
  | 'failed'
  | 'loading'
  | 'needsScope'
  | 'ready';

/**
 * The state of a read that is made only for a session whose token holds the scopes of listing:
 * the scopes decide first, then whether the answer is there, then whether the read failed.
 */
export function organizationReadState({
  hasData,
  isError,
  mayRead,
  scopesPending,
}: {
  hasData: boolean;
  isError: boolean;
  mayRead: boolean;
  /** The token is still being read: nothing is known of its scopes. */
  scopesPending: boolean;
}): OrganizationReadState {
  if (!scopesPending && !mayRead) {
    return 'needsScope';
  }
  if (hasData) {
    return 'ready';
  }

  return isError ? 'failed' : 'loading';
}

/**
 * What a card offers for linking. `available`: the button. `needsScope`: the session may write
 * the Feature but may not read what it would link, so it has none to choose among; the card says
 * so. `failed`: they could not be read. `none`: nothing is offered, because the session may not
 * write, the reads are on their way, or all of them are linked already.
 */
export type LinkOffer = 'available' | 'failed' | 'needsScope' | 'none';

export function linkOffer({
  linkableCount,
  linksReady,
  mayWrite,
  readState,
}: {
  linkableCount: number;
  /** The links of the Feature are read: which objects are linked is known. */
  linksReady: boolean;
  mayWrite: boolean;
  readState: OrganizationReadState;
}): LinkOffer {
  if (!mayWrite) {
    return 'none';
  }
  if (readState === 'needsScope' || readState === 'failed') {
    return readState;
  }

  return readState === 'ready' && linksReady && linkableCount > 0
    ? 'available'
    : 'none';
}
