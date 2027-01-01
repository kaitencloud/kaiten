import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDemoActivation,
  getDemoActivation,
} from '../demo-activation.api';

const queryKey = ['demo-activation'] as const;

const POLL_WHILE_CREATING_MS = 5000;

/**
 * Where the customer's demo organization stands, read again while it is being
 * created. Without a retry: a deployment that does not offer it answers 404.
 */
export function useDemoActivation() {
  return useQuery({
    queryKey,
    queryFn: ({ signal }) => getDemoActivation(signal),
    refetchInterval: (query) =>
      query.state.data?.state === 'creating' ? POLL_WHILE_CREATING_MS : false,
    retry: false,
  });
}

/** Asks for it. The answer already says where it stands. */
export function useCreateDemoActivation({ onError }: { onError: () => void }) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createDemoActivation,
    onError,
    onSuccess: (activation) => queryClient.setQueryData(queryKey, activation),
  });
}
