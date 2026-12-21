import { Download, Search } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { MatrixFamily } from '../../utils/license-matrix-columns.utils';
import { LicenseMatrixColumnPicker } from './license-matrix-column-picker';

type LicenseMatrixToolbarProps = {
  columnCount: number;
  diff: boolean;
  /**
   * The buffer holds unsaved edits: the export says it writes the saved
   * values, which the grid no longer shows alone.
   */
  exportsSaved: boolean;
  families: MatrixFamily[];
  onDiffChange: (diff: boolean) => void;
  onExport: () => void;
  onQueryChange: (q: string) => void;
  onToggleFamily: (familyKey: string) => void;
  q: string;
  rowCount: number;
  shownFamilies: ReadonlySet<string>;
  /** The actions of the page (the switch of the views, "New License"), at the right end of the toolbar, after the export: the same in every view. */
  actions?: ReactNode;
};

/**
 * The search on the rows, "differences only", the licences shown, the export
 * and, at the right end, the actions of the page. While edits are pending, a line beside the export, which describes
 * its button, says the file holds the saved values only.
 */
export function LicenseMatrixToolbar(props: LicenseMatrixToolbarProps) {
  const { t } = useTranslation();
  const diffId = useId();
  const exportNoteId = useId();
  // Typed text is the field's own: the URL follows it, and never rewrites it
  // under the cursor.
  const [q, setQ] = useState(props.q);
  // What the field has sent to the URL since the URL last spoke for itself.
  const sent = useRef(new Set<string>());
  // A search the URL brings back on its own (the back button, a link)
  // replaces what the field holds. One the field sent does not: the URL
  // follows the field, and may lag a keystroke behind it.
  useEffect(() => {
    if (sent.current.has(props.q)) return;
    sent.current.clear();
    setQ(props.q);
  }, [props.q]);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <InputGroup className="w-full self-start bg-card sm:w-72">
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          aria-label={t('Pages.Licenses.Matrix.Toolbar.search')}
          onChange={(event) => {
            setQ(event.target.value);
            sent.current.add(event.target.value.trim());
            props.onQueryChange(event.target.value);
          }}
          placeholder={t('Pages.Licenses.Matrix.Toolbar.search')}
          type="search"
          value={q}
        />
      </InputGroup>
      <div className="flex items-center gap-2">
        <Switch
          checked={props.diff}
          id={diffId}
          onCheckedChange={(checked) => props.onDiffChange(checked)}
        />
        <Label htmlFor={diffId}>
          {t('Pages.Licenses.Matrix.Toolbar.differencesOnly')}
        </Label>
      </div>
      <span className="text-xs text-muted-foreground" role="status">
        {t('Pages.Licenses.Matrix.Toolbar.rowCount', {
          count: props.rowCount,
        })}{' '}
        ·{' '}
        {t('Pages.Licenses.Matrix.Toolbar.columnCount', {
          count: props.columnCount,
        })}
      </span>
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
        <LicenseMatrixColumnPicker
          families={props.families}
          onToggle={props.onToggleFamily}
          shown={props.shownFamilies}
        />
        {props.exportsSaved ? (
          <span className="text-xs text-muted-foreground" id={exportNoteId}>
            {t('Pages.Licenses.Matrix.Toolbar.exportSaved')}
          </span>
        ) : null}
        <Button
          aria-describedby={props.exportsSaved ? exportNoteId : undefined}
          onClick={props.onExport}
          size="sm"
          type="button"
          variant="outline"
        >
          <Download aria-hidden="true" className="size-4" />
          {t('Pages.Licenses.Matrix.Toolbar.export')}
        </Button>
        {props.actions}
      </div>
    </div>
  );
}
