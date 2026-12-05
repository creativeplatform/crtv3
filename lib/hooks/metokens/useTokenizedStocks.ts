'use client';

import { useState, useEffect, useCallback } from 'react';
import type { TokenizedStockRecord } from '@/app/api/metokens/tokenized-stocks/route';

export type { TokenizedStockRecord };

export function useTokenizedStocks() {
  const [stocks, setStocks] = useState<TokenizedStockRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/metokens/tokenized-stocks');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch tokenized stocks');
      }
      setStocks(Array.isArray(data.tokens) ? data.tokens : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch tokenized stocks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { stocks, loading, error, refetch };
}
