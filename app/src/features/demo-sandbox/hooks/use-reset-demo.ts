import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { resetDemoData } from '../demo-sandbox.api';
import { showDemoRefusal } from '../utils/demo-refusal';
import { demoStatusQueryKey } from './use-demo-status';

// POST /demo/reset deletes the caller's demo sandbox data (customers, licenses,
// entitlements, instances -- everything use-seed-demo created, whether the seed
// finished or not), back to empty. It seeds nothing.
export function useResetDemoData() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: resetDemoData,
    onError: (error) => showDemoRefusal(error, t),
    onSuccess: () => {
      toast.success(t('Features.DemoSandbox.Toasts.resetStarted'));
    },
    // A refusal too: it says that the status on screen is out of date.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: demoStatusQueryKey }),
  });
}
