import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  onlyUnheard: boolean;
  onUnheardChange?: (checked: boolean) => void;
  hasWebhooks: boolean;
}

export function WebhookMatrixToolbar(props: Props) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <>
      <div className="w-full min-w-0 xl:w-[300px] xl:shrink xl:flex-initial">
        <InputGroup className="w-full max-w-full bg-card sm:w-[300px]">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label={t('Pages.Integrations.Webhooks.Matrix.search')}
            placeholder={t('Pages.Integrations.Webhooks.Matrix.search')}
            type="search"
            value={props.query}
            onChange={(event) => props.onQueryChange(event.target.value)}
          />
        </InputGroup>
      </div>
      {props.hasWebhooks ? (
        <div className="order-3 col-span-full flex h-10 items-center gap-2 xl:order-none xl:shrink-0">
          <Switch
            id={id}
            checked={props.onlyUnheard}
            onCheckedChange={props.onUnheardChange}
          />
          <Label className="whitespace-nowrap" htmlFor={id}>
            {t('Pages.Integrations.Webhooks.Matrix.onlyUnheard')}
          </Label>
        </div>
      ) : null}
    </>
  );
}
