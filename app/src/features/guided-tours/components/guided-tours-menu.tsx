import { Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { TourId } from '../tours';
import { WELCOME_TOUR, type WorkAreaId } from '../work-areas';

type GuidedToursMenuProps = {
  /** The areas of work with the tours this person is offered. */
  areas: { id: WorkAreaId; tours: TourId[] }[];
  onChangeAnswer: () => void;
  onStart: (id: TourId) => void;
};

/**
 * The guided tours in the header: the map of the console, then the tours by area of work.
 * Hidden below md: the side navigation the tours point at is then in a closed drawer.
 */
export function GuidedToursMenu({
  areas,
  onChangeAnswer,
  onStart,
}: GuidedToursMenuProps) {
  const { t } = useTranslation();
  const renderTour = (id: TourId) => (
    <DropdownMenuItem key={id} onClick={() => onStart(id)}>
      {t(`Features.GuidedTours.${id}.name`)}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label={t('Features.GuidedTours.menu')}
            className="hidden md:inline-flex"
            data-tour="guided-tours-menu"
            size="icon"
            variant="ghost"
          >
            <Compass />
          </Button>
        }
      />
      <DropdownMenuContent>
        {renderTour(WELCOME_TOUR)}
        <DropdownMenuSeparator />
        {areas.map(({ id, tours }) => (
          <DropdownMenuGroup key={id}>
            <DropdownMenuLabel>
              {t(`Features.GuidedTours.WorkAreas.${id}.name`)}
            </DropdownMenuLabel>
            {tours.map(renderTour)}
          </DropdownMenuGroup>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onChangeAnswer}>
          {t('Features.GuidedTours.WorkAreas.change')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
