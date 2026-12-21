import { type Ref, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/switch';

type ShowEndedLinksSwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** The switch, for the card to give the focus back to when nothing else of it is left. */
  switchRef?: Ref<HTMLElement>;
};

/**
 * The switch of the toolbar of a card of links that adds the links that ended (unlinked, or what
 * they named was deleted) after the live ones. It holds nothing: the card is told whether it
 * is on, and says when it is turned.
 */
export function ShowEndedLinksSwitch({
  checked,
  onCheckedChange,
  switchRef,
}: ShowEndedLinksSwitchProps) {
  const { t } = useTranslation();
  const switchId = useId();

  return (
    <label
      className="flex cursor-pointer items-center gap-2 text-sm md:ml-auto"
      htmlFor={switchId}
    >
      <Switch
        checked={checked}
        id={switchId}
        onCheckedChange={onCheckedChange}
        ref={switchRef}
        size="sm"
      />
      {t('Pages.Features.Detail.Links.showEnded')}
    </label>
  );
}
