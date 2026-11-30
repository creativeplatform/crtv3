"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Loader2, Wallet, Smartphone } from "lucide-react";
import { useLensSession } from "@/context/LensSessionContext";
import { shortenAddress } from "@/lib/utils/utils";
import Image from "next/image";
import makeBlockie from "ethereum-blockies-base64";

export function ConnectLensModal() {
  const {
    isConnectModalOpen,
    closeConnectModal,
    status,
    availableAccounts,
    connectError,
    connectEmbeddedWallet,
    connectExternalWallet,
    selectAccount,
    clearConnectError,
  } = useLensSession();

  const isBusy = status === 'connecting' || status === 'authenticating';

  return (
    <Dialog open={isConnectModalOpen} onOpenChange={closeConnectModal}>
      <DialogContent className="w-[95vw] max-w-[420px] p-4 sm:p-6">
        <DialogHeader className="pb-2">
          <DialogTitle className="text-lg">Connect Lens</DialogTitle>
          <DialogDescription className="text-sm">
            Choose the wallet that owns or manages your Lens profile.
          </DialogDescription>
        </DialogHeader>

        {connectError && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            {connectError}
            <button
              onClick={clearConnectError}
              className="ml-2 text-xs underline"
              type="button"
            >
              Clear
            </button>
          </div>
        )}

        {status === 'idle' || status === 'connecting' ? (
          <div className="space-y-3">
            <Button
              variant="outline"
              className="flex h-auto w-full items-center justify-start gap-3 p-4"
              onClick={connectEmbeddedWallet}
              disabled={isBusy}
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Wallet className="h-5 w-5" />
              )}
              <div className="text-left">
                <p className="font-medium">Use Creative TV wallet</p>
                <p className="text-xs text-muted-foreground">
                  Sign with your embedded smart wallet
                </p>
              </div>
            </Button>
            <Button
              variant="outline"
              className="flex h-auto w-full items-center justify-start gap-3 p-4"
              onClick={connectExternalWallet}
              disabled={isBusy}
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Smartphone className="h-5 w-5" />
              )}
              <div className="text-left">
                <p className="font-medium">Connect external wallet</p>
                <p className="text-xs text-muted-foreground">
                  MetaMask, Rainbow, Coinbase Wallet, etc.
                </p>
              </div>
            </Button>
          </div>
        ) : status === 'selecting' ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Select the Lens profile you want to use:
            </p>
            {availableAccounts.length === 0 ? (
              <p className="text-sm">No eligible Lens profiles found.</p>
            ) : (
              availableAccounts.map((account) => (
                <Button
                  key={account.address}
                  variant="outline"
                  className="flex h-auto w-full items-center justify-start gap-3 p-3"
                  onClick={() => selectAccount(account)}
                  disabled={isBusy}
                >
                  <Image
                    src={makeBlockie(account.address)}
                    alt=""
                    width={40}
                    height={40}
                    className="rounded-full"
                  />
                  <div className="text-left">
                    <p className="font-medium">
                      {account.handle ?? shortenAddress(account.address)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {shortenAddress(account.address)} · {account.role}
                    </p>
                  </div>
                </Button>
              ))
            )}
          </div>
        ) : status === 'authenticating' ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8">
            <Loader2 className="h-8 w-8 animate-spin" />
            <p className="text-sm text-muted-foreground">Confirm the signature in your wallet…</p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
