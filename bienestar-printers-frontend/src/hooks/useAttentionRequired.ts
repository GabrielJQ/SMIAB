import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';

export interface AttentionRequiredPrinter {
    alertId: string;
    type: 'TONER_LOW' | 'PREMATURE_CHANGE' | 'SUSPICIOUS_SWAP';
    createdAt: string;
    metadata: {
        level?: number;
        oldLevel?: number;
        newLevel?: number;
        difference?: number;
        at: string;
    };
    printer: {
        id: string;
        name: string;
        ip: string;
        tonerLevel: number;
        area: string;
    };
}

/**
 * @hook useAttentionRequired
 * @description Recupera alertas pendientes de la unidad y permite resolver una o varias.
 */
export function useAttentionRequired() {
    const queryClient = useQueryClient();

    const invalidate = () => {
        queryClient.invalidateQueries({ queryKey: ['printers', 'attention-required'] });
        queryClient.invalidateQueries({ queryKey: ['printers', 'status'] });
    };

    const query = useQuery({
        queryKey: ['printers', 'attention-required'],
        queryFn: async () => {
            const { data } = await api.get<AttentionRequiredPrinter[]>('/printers/unit/attention-required');
            return data;
        },
        refetchInterval: 5 * 60 * 1000,
    });

    const resolveMutation = useMutation({
        mutationFn: async (alertId: string) => {
            return api.post(`/printers/alerts/${alertId}/resolve`);
        },
        onSuccess: invalidate,
    });

    const resolveManyMutation = useMutation({
        mutationFn: async (alertIds: string[]) => {
            const results = await Promise.allSettled(
                alertIds.map((id) => api.post(`/printers/alerts/${id}/resolve`)),
            );
            const failed = results.filter((r) => r.status === 'rejected').length;
            return { total: alertIds.length, failed, ok: alertIds.length - failed };
        },
        onSuccess: invalidate,
    });

    return {
        ...query,
        resolveAlert: resolveMutation.mutateAsync,
        resolveAlerts: resolveManyMutation.mutateAsync,
        isResolving: resolveMutation.isPending || resolveManyMutation.isPending,
    };
}
