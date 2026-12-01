"use client";

import { Button } from "@/components/ui/button";
import { useLensSession } from "@/context/LensSessionContext";
import { shortenAddress } from "@/lib/utils/utils";

export function MobileLensSection() {
  const {
    lensAccount,
    selectedAccount,
    canWrite,
    status,
    openConnectModal,
    disconnect,
  } = useLensSession();

  const isLinked = canWrite;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground font-semibold">Lens</p>
      {isLinked ? (
        <div className="space-y-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
          <p className="text-xs text-green-600 dark:text-green-400">
            Lens connected · {selectedAccount?.handle ?? (lensAccount && shortenAddress(lensAccount))}
          </p>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-xs"
              onClick={() => disconnect()}
            >
              Disconnect
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className="w-full text-xs"
          disabled={status === 'wallet-picker'}
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("crtv:close-mobile-menu"));
            }
            openConnectModal();
          }}
        >
          Connect Lens
        </Button>
      )}
    </div>
  );
}
