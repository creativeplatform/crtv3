"use client";

import { Button } from "@/components/ui/button";
import { useLensSession } from "@/context/LensSessionContext";
import { CheckCircle2, Link2, LogIn } from "lucide-react";

export function SongchainLensConnect() {
  const { canWrite, lensAccount, status, openConnectModal } = useLensSession();
  const isBusy = status === 'connecting' || status === 'authenticating';

  if (canWrite) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm">
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        <span>
          Lens connected
          {lensAccount
            ? ` · ${lensAccount.slice(0, 6)}…${lensAccount.slice(-4)}`
            : ''}
          — you can post, like, and join the group.
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2 text-sm">
        <Link2 className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
        <span>
          Connect your Lens profile to post, reply, like, and join the group.
        </span>
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={isBusy}
        onClick={() => openConnectModal()}
      >
        <LogIn className="h-4 w-4 mr-2" />
        {isBusy ? 'Connecting…' : 'Connect Lens'}
      </Button>
    </div>
  );
}
