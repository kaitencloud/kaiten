import { Link } from '@tanstack/react-router';
import { useStore } from '@tanstack/react-store';
import { Columns3, PanelLeftClose } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  LicensePriceSummaryText,
  type LicenseWithPrices,
} from '@/domains/billing';
import {
  selectMatrixDraftContinued,
  selectMatrixVersionUnsaved,
} from '../../store';
import type { LicenseWithInstances } from '../../types';
import {
  type MatrixColumn,
  type MatrixFamily,
  newestDraftSlug,
} from '../../utils/license-matrix-columns.utils';
import { LIFECYCLE_LABEL_KEYS } from '../../utils/license-lifecycle-keys';
import { getLicenseLifecycleState } from '../../utils/license-lifecycle.utils';
import { LicenseLifecycleAction } from '../license-lifecycle-action';
import { LicenseLifecycleBadge } from '../license-lifecycle-badge';
import { ToDecideBadge } from './license-matrix-cell';
import { useLicenseMatrixEditing } from './license-matrix-editing-context';

type LicenseMatrixColumnHeadProps = {
  column: MatrixColumn;
  onPickVersion: (familyKey: string, versionSlug: string) => void;
  onToggleAllVersions: (familyKey: string) => void;
  /** The version with its prices, where billing is on. */
  priced: LicenseWithPrices | undefined;
  /** How many of the version's cells are to decide, as saved. */
  toDecide: number;
};

function VersionPicker({
  column,
  onPickVersion,
}: Pick<LicenseMatrixColumnHeadProps, 'column' | 'onPickVersion'>) {
  const { t } = useTranslation();
  const id = useId();
  const items = column.family.versions.map((version) => ({
    label: t('Pages.Licenses.Matrix.Head.versionOption', {
      number: version.version,
      state: t(LIFECYCLE_LABEL_KEYS[getLicenseLifecycleState(version)]),
    }),
    value: version.slug ?? '',
  }));

  return (
    <Select
      items={items}
      onValueChange={(next) =>
        typeof next === 'string' && onPickVersion(column.family.key, next)
      }
      value={column.license.slug ?? ''}
    >
      <SelectTrigger
        aria-label={t('Pages.Licenses.Matrix.Head.chooseVersion', {
          name: column.family.name,
        })}
        className="h-7 w-full text-xs"
        id={id}
        size="sm"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{items.map(renderVersion)}</SelectContent>
    </Select>
  );
}

function renderVersion(item: { label: string; value: string }) {
  return (
    <SelectItem key={item.value} value={item.value}>
      {item.label}
    </SelectItem>
  );
}

/** Why a draft cannot be published from its head, as the key that says it. */
function publishHeldKey(held: {
  continued: boolean;
  locked: boolean;
  toDecide: number;
  unsaved: boolean;
}) {
  if (held.locked) return 'Pages.Licenses.Matrix.Head.publishSaving';
  if (held.unsaved) return 'Pages.Licenses.Matrix.Head.publishUnsaved';
  if (held.continued) return 'Pages.Licenses.Matrix.Head.publishContinued';
  if (held.toDecide > 0) return 'Pages.Licenses.Matrix.Head.publishToDecide';
  return undefined;
}

/**
 * The published versions of a family whose changes a save puts on this
 * draft by default: those of its family, when it is the family's newest.
 */
const continuedFrom = (family: MatrixFamily, license: LicenseWithInstances) =>
  newestDraftSlug(family) === license.slug
    ? family.versions.flatMap((version) =>
        getLicenseLifecycleState(version) === 'PUBLISHED' && version.slug
          ? [version.slug]
          : [],
      )
    : [];

/**
 * Publishes a draft from its head, with the confirmation and the
 * `license.publish` permission of the License page. Not while a save runs,
 * nor while the matrix holds changes not saved that go to this draft, its
 * own or those of a published version of its family that a save continues
 * it with: it would be published without them, and they would then go to a
 * new draft. Not while cells are to decide either: the server refuses it
 * (`PublishLicense.CellsToDecide`).
 */
function PublishDraft({
  family,
  license,
  toDecide,
}: {
  family: MatrixFamily;
  license: LicenseWithInstances;
  toDecide: number;
}) {
  const { locked, store } = useLicenseMatrixEditing();
  const unsaved = useStore(store, (state) =>
    selectMatrixVersionUnsaved(state, license.slug ?? ''),
  );
  const continued = useStore(store, (state) =>
    selectMatrixDraftContinued(state, continuedFrom(family, license)),
  );

  return (
    <div className="flex">
      <LicenseLifecycleAction
        appearance="row"
        license={license}
        unavailableKey={publishHeldKey({
          continued,
          locked,
          toDecide,
          unsaved,
        })}
      />
    </div>
  );
}

/** How many cells of the version are to decide, drawn as a cell reads it. */
function ToDecideCount({ count }: { count: number }) {
  const { t } = useTranslation();
  if (count === 0) return null;

  return (
    <ToDecideBadge className="self-start">
      {t('Pages.Licenses.Matrix.Head.toDecide', { count })}
    </ToDecideBadge>
  );
}

function InstanceCount({ license }: { license: LicenseWithInstances }) {
  const { t } = useTranslation();

  return (
    <span className="text-xs text-muted-foreground">
      {license.nbInstances === 0
        ? t('Pages.Licenses.Matrix.Head.noInstance')
        : t('Pages.Licenses.Matrix.Head.instances', {
            count: license.nbInstances,
          })}
    </span>
  );
}

/**
 * The head of a column: the licence and how it is sold, the version shown and
 * how many instances are on it, and how many of its cells are to decide. A
 * family shown in one version can be shown with every version, and the other
 * way round; one with a newer draft says so and switches to it. A draft is
 * published from here, once none of its cells is to decide.
 */
export function LicenseMatrixColumnHead({
  column,
  onPickVersion,
  onToggleAllVersions,
  priced,
  toDecide,
}: LicenseMatrixColumnHeadProps) {
  const { t } = useTranslation();
  const { draft, expanded, family, license } = column;
  const ToggleIcon = expanded ? PanelLeftClose : Columns3;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-1">
        <Link
          className="font-semibold text-foreground hover:underline"
          params={{ licenseSlug: license.slug ?? '' }}
          to="/catalog/licenses/$licenseSlug"
        >
          {family.name}
        </Link>
        {family.versions.length > 1 ? (
          <Button
            aria-label={t(
              expanded
                ? 'Pages.Licenses.Matrix.Head.oneVersion'
                : 'Pages.Licenses.Matrix.Head.allVersions',
              { name: family.name },
            )}
            className="size-6 shrink-0"
            onClick={() => onToggleAllVersions(family.key)}
            size="icon"
            title={t(
              expanded
                ? 'Pages.Licenses.Matrix.Head.oneVersion'
                : 'Pages.Licenses.Matrix.Head.allVersions',
              { name: family.name },
            )}
            type="button"
            variant="ghost"
          >
            <ToggleIcon aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
      </div>
      <LicensePriceSummaryText
        className="text-xs text-muted-foreground"
        license={priced}
      />
      {expanded ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium">
            {t('Pages.Licenses.Matrix.Head.versionNumber', {
              number: license.version,
            })}
          </span>
          <LicenseLifecycleBadge license={license} />
        </div>
      ) : (
        <VersionPicker column={column} onPickVersion={onPickVersion} />
      )}
      <InstanceCount license={license} />
      <ToDecideCount count={toDecide} />
      {getLicenseLifecycleState(license) === 'DRAFT' ? (
        <PublishDraft family={family} license={license} toDecide={toDecide} />
      ) : null}
      {draft ? (
        <Button
          className="h-auto justify-start px-0 text-xs"
          onClick={() => onPickVersion(family.key, draft.slug ?? '')}
          type="button"
          variant="link"
        >
          {t('Pages.Licenses.Matrix.Head.draftExists', {
            number: draft.version,
          })}
        </Button>
      ) : null}
    </div>
  );
}
