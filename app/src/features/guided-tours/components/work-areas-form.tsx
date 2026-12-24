import { Check } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChoiceButton } from '@/components/choice-button';
import { Button } from '@/components/ui/button';
import {
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import type { TourId } from '../tours';
import type { WorkAreaId } from '../work-areas';

type WorkAreasFormProps = {
  initial: WorkAreaId[];
  offered: WorkAreaId[];
  /** `tour` is the one to start, absent when the person wants none. */
  onSubmit: (selected: WorkAreaId[], tour?: TourId) => void;
  /** The tour a person who ticked these areas is offered, if any. */
  tourOf: (selected: WorkAreaId[]) => TourId | undefined;
};

/** The question about what the person comes to do, then the offer of a tour of it. */
export function WorkAreasForm({
  initial,
  offered,
  onSubmit,
  tourOf,
}: WorkAreasFormProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [selected, setSelected] = useState(initial);
  const tour = tourOf(selected);
  // No tour on a phone: the navigation it points at is in a closed drawer.
  const offersTour = !isMobile && (selected.length === 0 || Boolean(tour));
  const toggle = (id: WorkAreaId) =>
    setSelected((current) =>
      current.includes(id)
        ? current.filter((other) => other !== id)
        : [...current, id],
    );
  const renderArea = (id: WorkAreaId) => (
    <ChoiceButton
      detail={t(`Features.GuidedTours.WorkAreas.${id}.detail`)}
      key={id}
      label={t(`Features.GuidedTours.WorkAreas.${id}.label`)}
      onSelect={() => toggle(id)}
      selected={selected.includes(id)}
      trailing={
        selected.includes(id) ? (
          <Check aria-hidden className="size-4 text-foreground" />
        ) : null
      }
    />
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('Features.GuidedTours.WorkAreas.title')}</DialogTitle>
        <DialogDescription>
          {isMobile
            ? t('Features.GuidedTours.WorkAreas.descriptionPhone')
            : t('Features.GuidedTours.WorkAreas.description')}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="flex flex-col gap-2">{offered.map(renderArea)}</div>
      </DialogBody>
      <DialogFooter>
        {offersTour ? (
          <>
            <Button onClick={() => onSubmit(selected)} variant="outline">
              {t('Features.GuidedTours.WorkAreas.skip')}
            </Button>
            <Button disabled={!tour} onClick={() => onSubmit(selected, tour)}>
              {t('Features.GuidedTours.WorkAreas.start')}
            </Button>
          </>
        ) : (
          <Button onClick={() => onSubmit(selected)}>
            {t('Features.GuidedTours.WorkAreas.confirm')}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
