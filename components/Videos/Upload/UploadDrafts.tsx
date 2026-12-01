"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useWalletAuth } from "@/lib/auth/useWalletAuth";
import { walletAuthHeadersToArgs } from "@/lib/auth/require-wallet";
import { listUploadDrafts, type UploadDraft } from "@/services/upload-drafts";

export default function UploadDrafts({ uploadPath }: { uploadPath: string }) {
  const [drafts, setDrafts] = useState<UploadDraft[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const wallet = useWalletAuth();
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  useEffect(() => {
    let current = true;
    const headers = walletRef.current.getCachedAuthHeaders();
    if (headers) {
      setPending(true);
      void listUploadDrafts(walletAuthHeadersToArgs(headers))
        .then(result => { if (current) setDrafts(result); })
        .catch(() => { if (current) setError(true); })
        .finally(() => { if (current) setPending(false); });
    }
    return () => { current = false; };
  }, [uploadPath]);

  async function loadDrafts() {
    setPending(true);
    setError(false);
    try {
      setDrafts(await listUploadDrafts(walletAuthHeadersToArgs(await wallet.getAuthHeaders())));
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="Your drafts" className="mx-auto my-4 max-w-4xl rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Your drafts</h2>
        {(!drafts || error) && (
          <Button type="button" variant="outline" size="sm" onClick={loadDrafts} disabled={pending || !wallet.isReady}>
            {pending ? "Loading drafts…" : error ? "Retry" : "View drafts"}
          </Button>
        )}
      </div>
      {error && <p role="status" className="mt-2 text-sm text-muted-foreground">Couldn’t load drafts. Try again.</p>}
      {drafts?.length === 0 && <p className="mt-2 text-sm text-muted-foreground">You don’t have any saved upload drafts.</p>}
      {!!drafts?.length && (
        <ul className="mt-2 divide-y">
          {drafts.map(draft => (
            <li key={draft.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 break-words text-sm">{draft.title}</span>
              <Button asChild variant="outline" size="sm">
                <Link href={`${uploadPath}?draft=${draft.id}`} aria-label={`Continue ${draft.title}`}>Continue</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
