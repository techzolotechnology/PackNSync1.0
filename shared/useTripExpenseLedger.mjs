import { useCallback, useEffect, useRef, useState } from 'react';

export function useTripExpenseLedger(load, subscribe) {
    const [ledger, setLedger] = useState(null);
    const [loadError, setLoadError] = useState('');
    const requestNumber = useRef(0);

    const refresh = useCallback(async () => {
        const request = ++requestNumber.current;
        try {
            const next = await load();
            if (request === requestNumber.current) {
                setLedger(next);
                setLoadError('');
            }
        } catch (error) {
            if (request === requestNumber.current) {
                if ([401, 403, 404].includes(error.response?.status ?? error.status)) setLedger(null);
                setLoadError(error.response?.data?.message || error.message || 'Could not load trip expenses.');
            }
        }
    }, [load]);

    useEffect(() => {
        refresh();
        const unsubscribe = subscribe(refresh);
        return () => {
            requestNumber.current += 1;
            unsubscribe();
        };
    }, [refresh, subscribe]);

    return { ledger, loadError, refresh };
}
