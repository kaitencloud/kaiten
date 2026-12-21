import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import { isSameField } from '@/lib/api/fresh-write';
import { entitlementGroupsQueryOptions } from '../../queries';
import { EntitlementGroupBadges } from '../groups/entitlement-group-badges';
import { EntitlementGroupCommandList } from '../groups/entitlement-group-selector-parts';
import { useEntitlementGroupSelectorState } from '../groups/use-entitlement-group-selector-state';
import {
  INLINE_EDIT,
  type EntitlementFieldProps,
} from './entitlement-detail-fields';

const groupSlugsOf = (entitlement: Entitlement) =>
  entitlement.entitlementGroups?.flatMap((group) =>
    group.slug ? [group.slug] : [],
  ) ?? [];

type GroupsEditorProps = {
  initial: string[];
  onCommit: (groupSlugs: string[]) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/**
 * The groups of the creation form, in place: the list searches the groups,
 * toggles them, and creates the one typed when none matches.
 */
function GroupsEditor({
  initial,
  onCommit,
  onCancel,
  setDismissHandler,
}: GroupsEditorProps) {
  const { t } = useTranslation();
  const listboxId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(initial);
  const state = useEntitlementGroupSelectorState({
    disabled: false,
    onChange: setDraft,
    open: true,
    value: draft,
  });
  const canCommit = !isSameField(draft, initial);

  useCommitOnDismiss({ setDismissHandler, draft, canCommit, onCommit });

  return (
    <div className="flex flex-col gap-2">
      <EntitlementGroupBadges groups={state.selectedGroups} maxVisible={8} />
      <EntitlementGroupCommandList
        listboxId={listboxId}
        autoFocusSearch
        canCreateGroup={state.canCreateGroup}
        filteredGroups={state.filteredGroups}
        handleCreateGroup={state.handleCreateGroup}
        handleToggleGroup={state.handleToggleGroup}
        isCreatingGroup={state.isCreatingGroup}
        isOpen
        searchInputRef={searchInputRef}
        searchQuery={state.searchQuery}
        setSearchQuery={state.setSearchQuery}
        value={draft}
      />
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(draft)}
        onCancel={onCancel}
      />
    </div>
  );
}

function GroupsValue({
  entitlement,
  groupSlugs,
}: {
  entitlement: Entitlement;
  groupSlugs: string[];
}) {
  const { t } = useTranslation();
  const { data } = useQuery(entitlementGroupsQueryOptions);
  // While a new choice saves, the names of the groups come from the list.
  const names = new Map(
    [...(data?.items ?? []), ...(entitlement.entitlementGroups ?? [])].flatMap(
      (group) => (group.slug ? [[group.slug, group.name] as const] : []),
    ),
  );

  return (
    <EntitlementGroupBadges
      groups={groupSlugs.map((slug) => ({
        name: names.get(slug) ?? slug,
        slug,
      }))}
      maxVisible={4}
      emptyLabel={t('Pages.Entitlements.Detail.fallback.notAvailable')}
    />
  );
}

/** The groups the entitlement is sorted into, saved together when the editor closes. */
export function EntitlementGroupsField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  function renderGroups(groupSlugs: string[]) {
    return <GroupsValue entitlement={entitlement} groupSlugs={groupSlugs} />;
  }

  return (
    <InlineEditPopover<string[]>
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editGroups`)}
      fieldLabel={t('Pages.Entitlements.Detail.Overview.general.fields.groups')}
      value={groupSlugsOf(entitlement)}
      isEqual={isSameField}
      renderValue={renderGroups}
      onSave={(groupSlugs) => onSaveFields({ groupSlugs })}
      contentClassName="w-80"
    >
      {({ value: initial, commit, cancel, setDismissHandler }) => (
        <GroupsEditor
          initial={initial}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
