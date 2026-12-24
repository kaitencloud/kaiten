import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { InlineSelect } from '@/functionals/inline-edit';
import { useSetFlagLinkRole } from '../hooks/use-set-flag-link-role';
import {
  NO_ROLE,
  ROLE_LABEL_KEYS,
  ROLE_OPTIONS,
  type RoleOption,
  roleOptionOf,
} from '../logic/flag-link-role';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from './empty-value';

const getOptionValue = (option: RoleOption) => option;

/** The role of a link as text: what it is, or a dash for a link with none. */
export function FlagRoleText({ role }: { role: FeatureFlagLink['role'] }) {
  const { t } = useTranslation();

  return role ? (
    <span>{t(ROLE_LABEL_KEYS[role])}</span>
  ) : (
    <span className={EMPTY_VALUE_CLASS_NAME}>{EMPTY_VALUE}</span>
  );
}

function RoleBadge({ option }: { option: RoleOption }) {
  const { t } = useTranslation();

  return (
    <Badge variant="outline">
      <span
        className={option === NO_ROLE ? 'text-muted-foreground' : undefined}
      >
        {t(ROLE_LABEL_KEYS[option])}
      </span>
    </Badge>
  );
}

const renderRoleOption = (option: RoleOption) => <RoleBadge option={option} />;

// The value the editor holds is a choice, and anything it does not know reads as none.
const renderRole = (value: string | null | undefined) =>
  renderRoleOption(ROLE_OPTIONS.find((option) => option === value) ?? NO_ROLE);

type FeatureFlagRoleFieldProps = {
  /** The name of the Feature, for a screen that is not its page: a refusal then names it. */
  featureName?: string;
  featureSlug: string;
  link: FeatureFlagLink;
  /** The session may not write a Feature: the role is read as text. */
  readOnly: boolean;
};

/**
 * The role of a live link, changed where it is shown, as the status of a flag is: the value is
 * the button, a click lists the four roles and "None", and a pick is saved at once and can be
 * put back from the toast. Picking "None" sends the link with no role. A session that may not
 * write a Feature reads the role as text.
 */
export function FeatureFlagRoleField({
  featureName,
  featureSlug,
  link,
  readOnly,
}: FeatureFlagRoleFieldProps) {
  const { t } = useTranslation();
  const setRole = useSetFlagLinkRole(featureSlug, featureName);
  const name = link.flag.name;

  if (readOnly) {
    return <FlagRoleText role={link.role} />;
  }

  return (
    <InlineSelect
      // Under its value and no wider than the roles: a table's cell has columns and rows around
      // it, which a list as wide as a searchable one covers.
      align="start"
      contentClassName="w-auto min-w-40"
      fieldLabel={t('Features.FeatureCatalog.roleField.label')}
      getOptionLabel={(option) => t(ROLE_LABEL_KEYS[option])}
      getOptionValue={getOptionValue}
      label={t('Features.FeatureCatalog.roleField.edit', {
        name,
      })}
      onSave={(option) => setRole(link, option)}
      options={ROLE_OPTIONS}
      renderOption={renderRoleOption}
      renderValue={renderRole}
      value={roleOptionOf(link.role)}
      variant="bare"
    />
  );
}
