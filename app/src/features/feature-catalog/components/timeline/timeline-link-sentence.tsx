import { useTranslation } from 'react-i18next';
import { ROLE_LABEL_KEYS } from '@/domains/feature-catalog';
import type {
  LinkChange,
  TimelineRow,
} from '../../utils/feature-timeline-rows';

type LinkRow = Extract<TimelineRow, { kind: 'entitlementLink' | 'flagLink' }>;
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

const hasRoleSentence = (
  action: LinkChange,
): action is keyof typeof FLAG_LINK_WITH_ROLE_KEYS =>
  Object.hasOwn(FLAG_LINK_WITH_ROLE_KEYS, action);

/** The sentence of a feature flag's link: the fact, the flag and, when it matters, the role. */
function FlagLinkSentence({ row }: { row: FlagLinkRow }) {
  const { t } = useTranslation();
  const { action, fromRole, name, role } = row;
  const roleText = role ? t(ROLE_LABEL_KEYS[role]) : '';
  const fromRoleText = fromRole ? t(ROLE_LABEL_KEYS[fromRole]) : '';

  if (action === 'roleChanged' && (role || fromRole)) {
    const key = !fromRole
      ? ROLE_CHANGE_KEYS.fromNone
      : !role
        ? ROLE_CHANGE_KEYS.toNone
        : ROLE_CHANGE_KEYS.fromRoleToRole;

    return (
      <p className="text-sm">
        {t(key, { from: fromRoleText, name, role: roleText })}
      </p>
    );
  }
  if (role && hasRoleSentence(action)) {
    return (
      <p className="text-sm">
        {t(FLAG_LINK_WITH_ROLE_KEYS[action], { name, role: roleText })}
      </p>
    );
  }

  return <p className="text-sm">{t(FLAG_LINK_KEYS[action], { name })}</p>;
}

/**
 * What happened to a link, in a sentence that names the object and, for a feature flag, the
 * role the link has, had or changed to. The name is the one the entry kept and is not a link:
 * the object may be gone, or called something else by now.
 */
export function TimelineLinkSentence({ row }: { row: LinkRow }) {
  const { t } = useTranslation();

  if (row.kind === 'flagLink') {
    return <FlagLinkSentence row={row} />;
  }

  return (
    <p className="text-sm">
      {t(ENTITLEMENT_LINK_KEYS[row.action], { name: row.name })}
    </p>
  );
}
