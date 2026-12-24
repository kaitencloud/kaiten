import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { seedDemoData } from '../demo-sandbox.api';
import { showDemoRefusal } from '../utils/demo-refusal';
import { demoStatusQueryKey } from './use-demo-status';

// POST /demo/seed creates the caller's demo sandbox data, after removing what a
// run that did not finish left. Refused once the whole dataset is there;
// use-reset-demo's mutation is the counterpart that clears it back to empty.
export function useSeedDemoData() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: seedDemoData,
    onError: (error) => showDemoRefusal(error, t),
    onSuccess: () => {
      toast.success(t('Features.DemoSandbox.Toasts.seedStarted'));
    },
    // A refusal too: it says that the status on screen is out of date.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: demoStatusQueryKey }),
  });
}
