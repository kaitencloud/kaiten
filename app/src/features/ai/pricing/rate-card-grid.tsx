import { Pin } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiUsage, Model } from '@/api-client';
import { MatrixGrid } from '@/functionals/matrix-grid';
import type { AiRequestType } from './engine';
import { ModelCell } from './rate-card-cell';
import { ModelHeader, VersionHeader } from './rate-card-headers';
import {
  type CellRef,
  isSameCell,
  type RateCardVersion,
  type VendorGroup,
} from './rate-card-model';
import { WildcardCell } from './rate-card-wildcard-cell';

export type RateCardGridProps = {
  /** Vendors whose models are folded away. */
  collapsed: ReadonlySet<string>;
  creditValue: string | null;
  /** What the body says when no model is left to show. */
  emptyMessage: string;
  /** A version a link pointed at: its column is marked. */
  focusVersion?: string;
  groups: readonly VendorGroup[];
  /** The whole catalogue, for what the wildcards cover. */
  models: readonly Model[];
  onSelect: (cell: CellRef) => void;
  onToggleVendor: (vendor: string) => void;
  /** The pool's name, for what the column heads say of its grants. */
  poolName: string;
  reference: AiUsage;
  selected: CellRef | null;
  type: AiRequestType;
  versions: readonly RateCardVersion[];
};

/**
 * The rate card: one row per model, grouped by vendor, one column per licence
 * version, with the wildcards of each version pinned under the head.
 */
export function RateCardGrid(props: RateCardGridProps) {
  const { t } = useTranslation();
  const { groups, versions } = props;

  function renderVersionHead(version: RateCardVersion) {
    return (
      <MatrixGrid.ColumnHead
        description={t('AI.Pricing.grid.opened')}
        key={version.slug}
        marked={props.focusVersion === version.slug}
      >
        <VersionHeader poolName={props.poolName} version={version} />
      </MatrixGrid.ColumnHead>
    );
  }

  function renderWildcard(version: RateCardVersion) {
    return (
      <MatrixGrid.Cell className="bg-secondary" key={version.slug}>
        <WildcardCell
          models={props.models}
          onSelect={props.onSelect}
          reference={props.reference}
          selected={isSameCell(props.selected, {
            licenseSlug: version.slug,
            modelSlug: null,
          })}
          type={props.type}
          version={version}
        />
      </MatrixGrid.Cell>
    );
  }

  function renderModelCell(model: Model, version: RateCardVersion) {
    return (
      <MatrixGrid.Cell key={version.slug}>
        <ModelCell
          creditValue={props.creditValue}
          model={model}
          onSelect={props.onSelect}
          reference={props.reference}
          selected={isSameCell(props.selected, {
            licenseSlug: version.slug,
            modelSlug: model.slug,
          })}
          type={props.type}
          version={version}
        />
      </MatrixGrid.Cell>
    );
  }

  function renderModel(model: Model) {
    return (
      <MatrixGrid.Row key={model.slug}>
        <MatrixGrid.RowHead>
          <ModelHeader model={model} reference={props.reference} />
        </MatrixGrid.RowHead>
        {versions.map((version) => renderModelCell(model, version))}
      </MatrixGrid.Row>
    );
  }

  function renderGroup(group: VendorGroup) {
    const open = !props.collapsed.has(group.vendor);

    return (
      <Fragment key={group.vendor}>
        <MatrixGrid.Row>
          <MatrixGrid.GroupToggle
            onToggle={() => props.onToggleVendor(group.vendor)}
            open={open}
          >
            {t('AI.Pricing.grid.vendorGroup', {
              count: group.models.length,
              vendor: group.vendor,
            })}
          </MatrixGrid.GroupToggle>
        </MatrixGrid.Row>
        {open ? group.models.map(renderModel) : null}
      </Fragment>
    );
  }

  return (
    <MatrixGrid
      aria-label={t('AI.Pricing.grid.region')}
      columns={versions.length + 1}
    >
      <MatrixGrid.Head>
        <MatrixGrid.Row>
          <MatrixGrid.Corner>
            <span className="font-medium text-foreground">
              {t('AI.Pricing.grid.corner')}
            </span>{' '}
            <span className="text-xs">· {t('AI.Pricing.grid.cornerHint')}</span>
          </MatrixGrid.Corner>
          {versions.map(renderVersionHead)}
        </MatrixGrid.Row>
        <MatrixGrid.Row className="shadow-[0_3px_6px_-4px_rgb(0_0_0/0.2)]">
          <MatrixGrid.RowHead className="bg-secondary">
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <Pin aria-hidden="true" className="size-3.5" />
              {t('AI.Pricing.grid.anyModel')}
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {t('AI.Pricing.grid.anyModelHint')}
            </span>
          </MatrixGrid.RowHead>
          {versions.map(renderWildcard)}
        </MatrixGrid.Row>
      </MatrixGrid.Head>
      <MatrixGrid.Body>
        {groups.length === 0 ? (
          <MatrixGrid.Empty>{props.emptyMessage}</MatrixGrid.Empty>
        ) : (
          groups.map(renderGroup)
        )}
      </MatrixGrid.Body>
    </MatrixGrid>
  );
}
