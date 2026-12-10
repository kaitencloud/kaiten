import { Columns3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { MatrixFamily } from '../../utils/license-matrix-columns.utils';

type LicenseMatrixColumnPickerProps = {
  families: MatrixFamily[];
  onToggle: (familyKey: string) => void;
  shown: ReadonlySet<string>;
};

/**
 * Which licences the matrix shows. A licence whose every version is archived
 * is left out until it is chosen here; the choice is in the link.
 */
export function LicenseMatrixColumnPicker({
  families,
  onToggle,
  shown,
}: LicenseMatrixColumnPickerProps) {
  const { t } = useTranslation();

  function renderFamily(family: MatrixFamily) {
    return (
      <DropdownMenuCheckboxItem
        checked={shown.has(family.key)}
        closeOnClick={false}
        key={family.key}
        onCheckedChange={() => onToggle(family.key)}
      >
        <span className="flex-1">{family.name}</span>
        {family.archivedOnly ? (
          <span className="text-xs text-muted-foreground">
            {t('Pages.Licenses.Matrix.Toolbar.archived')}
          </span>
        ) : null}
      </DropdownMenuCheckboxItem>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" type="button" variant="outline">
            <Columns3 aria-hidden="true" className="size-4" />
            {t('Pages.Licenses.Matrix.Toolbar.columns', {
              count: shown.size,
            })}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t('Pages.Licenses.Matrix.Toolbar.columnsLabel')}
          </DropdownMenuLabel>
          {families.map(renderFamily)}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
