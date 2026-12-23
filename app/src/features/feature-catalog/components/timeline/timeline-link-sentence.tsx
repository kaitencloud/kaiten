import type { ReactElement } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ROLE_LABEL_KEYS } from '@/domains/feature-catalog';
import type {
  LinkChange,
  TimelineRow,
} from '../../utils/feature-timeline-rows';
import { TimelineObjectReference } from './timeline-object-reference';
import { TimelineReleaseReference } from './timeline-release-reference';

type LinkRow = Extract<
  TimelineRow,
  { kind: 'entitlementLink' | 'flagLink' | 'releaseLink' }
>;
type FlagLinkRow = Extract<TimelineRow, { kind: 'flagLink' }>;

// Written out in full, since no check reads a key built from a value at run time.
const FLAG_LINK_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.FlagLink.linked',
  unlinked: 'Pages.Features.Detail.Timeline.FlagLink.unlinked',
  deleted: 'Pages.Features.Detail.Timeline.FlagLink.deleted',
  roleChanged: 'Pages.Features.Detail.Timeline.FlagLink.roleChanged',
  changed: 'Pages.Features.Detail.Timeline.FlagLink.changed',
} as const satisfies Record<LinkChange, string>;

// The same facts when the link has a role to name.
const FLAG_LINK_WITH_ROLE_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.FlagLink.linkedWithRole',
  unlinked: 'Pages.Features.Detail.Timeline.FlagLink.unlinkedWithRole',
  deleted: 'Pages.Features.Detail.Timeline.FlagLink.deletedWithRole',
} as const satisfies Partial<Record<LinkChange, string>>;

// A change of role, by what the role was and what it became.
const ROLE_CHANGE_KEYS = {
  fromRoleToRole: 'Pages.Features.Detail.Timeline.FlagLink.roleChangedFromTo',
  fromNone: 'Pages.Features.Detail.Timeline.FlagLink.roleGiven',
  toNone: 'Pages.Features.Detail.Timeline.FlagLink.roleRemoved',
} as const;

const ENTITLEMENT_LINK_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.EntitlementLink.linked',
  unlinked: 'Pages.Features.Detail.Timeline.EntitlementLink.unlinked',
  deleted: 'Pages.Features.Detail.Timeline.EntitlementLink.deleted',
  roleChanged: 'Pages.Features.Detail.Timeline.EntitlementLink.changed',
  changed: 'Pages.Features.Detail.Timeline.EntitlementLink.changed',
} as const satisfies Record<LinkChange, string>;

const RELEASE_LINK_KEYS = {
  linked: 'Pages.Features.Detail.Timeline.ReleaseLink.linked',
  unlinked: 'Pages.Features.Detail.Timeline.ReleaseLink.unlinked',
  deleted: 'Pages.Features.Detail.Timeline.ReleaseLink.deleted',
  roleChanged: 'Pages.Features.Detail.Timeline.ReleaseLink.changed',
  changed: 'Pages.Features.Detail.Timeline.ReleaseLink.changed',
} as const satisfies Record<LinkChange, string>;

const hasRoleSentence = (
  action: LinkChange,
): action is keyof typeof FLAG_LINK_WITH_ROLE_KEYS =>
  Object.hasOwn(FLAG_LINK_WITH_ROLE_KEYS, action);

type SentenceProps = {
  i18nKey: string;
  /** What draws the name of what the link is to. */
  object: ReactElement;
  /** The roles the sentence names, in the words of the console. */
  values?: { from?: string; role?: string };
};

// The text puts `<object/>` where the name goes. The name is never a value of the text: one that
// held a tag or braces would be read as part of the sentence, and lose characters.
function Sentence({ i18nKey, object, values }: SentenceProps) {
  const { t } = useTranslation();

  return (
    <p className="text-sm wrap-anywhere">
      <Trans components={{ object }} i18nKey={i18nKey} t={t} values={values} />
    </p>
  );
}

/** The sentence of a feature flag's link: the fact, the flag and, when it matters, the role. */
function FlagLinkSentence({ row }: { row: FlagLinkRow }) {
  const { t } = useTranslation();
  const { action, fromRole, role } = row;
  const roleText = role ? t(ROLE_LABEL_KEYS[role]) : '';
  const fromRoleText = fromRole ? t(ROLE_LABEL_KEYS[fromRole]) : '';
  const object = <TimelineObjectReference row={row} />;

  if (action === 'roleChanged' && (role || fromRole)) {
    const key = !fromRole
      ? ROLE_CHANGE_KEYS.fromNone
      : !role
        ? ROLE_CHANGE_KEYS.toNone
        : ROLE_CHANGE_KEYS.fromRoleToRole;

    return (
      <Sentence
        i18nKey={key}
        object={object}
        values={{ from: fromRoleText, role: roleText }}
      />
    );
  }
  if (role && hasRoleSentence(action)) {
    return (
      <Sentence
        i18nKey={FLAG_LINK_WITH_ROLE_KEYS[action]}
        object={object}
        values={{ role: roleText }}
      />
    );
  }

  return <Sentence i18nKey={FLAG_LINK_KEYS[action]} object={object} />;
}

/**
 * What happened to a link, in a sentence that names the object and, for a feature flag, the
 * role the link has, had or changed to. The name is the one the entry kept, since the object
 * may be called something else by now, and leads to the object's page while it exists. A
 * Release is named by its version, as the one a change of stage came with is.
 */
export function TimelineLinkSentence({ row }: { row: LinkRow }) {
  switch (row.kind) {
    case 'flagLink':
      return <FlagLinkSentence row={row} />;
    case 'entitlementLink':
      return (
        <Sentence
          i18nKey={ENTITLEMENT_LINK_KEYS[row.action]}
          object={<TimelineObjectReference row={row} />}
        />
      );
    case 'releaseLink':
      return (
        <Sentence
          i18nKey={RELEASE_LINK_KEYS[row.action]}
          object={<TimelineReleaseReference release={row.release} />}
        />
      );
  }
}
