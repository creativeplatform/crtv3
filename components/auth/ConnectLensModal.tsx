"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { CheckCircle2, Loader2, Wallet, Smartphone } from "lucide-react";
import { useLensSession } from "@/context/LensSessionContext";
import { shortenAddress } from "@/lib/utils/utils";
import Image from "next/image";
import makeBlockie from "ethereum-blockies-base64";

export function ConnectLensModal() {
  const {
    isConnectModalOpen,
    closeConnectModal,
    status,
    selectedAccount,
    availableAccounts,
    connectError,
    connectEmbeddedWallet,
    connectExternalWallet,
    connectedExternalWallets,
    selectExternalWallet,
    chooseWallet,
    selectAccount,
    clearConnectError,
  } = useLensSession();

  return (
    <Dialog open={isConnectModalOpen} onOpenChange={(open) => {
      if (!open) closeConnectModal();
    }}>
      <DialogContent className="w-[95vw] max-w-[420px] p-4 sm:p-6">
        <DialogHeader className="pb-2">
          <DialogTitle className="text-lg">
            {status === 'linked' ? 'Lens connected' : 'Connect Lens'}
          </DialogTitle>
          <DialogDescription className="text-sm">
            {status === 'linked' ? 'You can now post and comment on Lens.'
              : status === 'selecting' ? 'Wallet connected. Choose your Lens profile to sign in.'
              : status === 'authenticating' ? 'Approve the Lens sign-in request in your wallet.'
              : 'Choose the wallet that owns or manages your Lens profile.'}
          </DialogDescription>
        </DialogHeader>

        {connectError && (
          <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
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

        {status === 'idle' ? (
          <div className="space-y-3">
            {connectedExternalWallets.map((address) => (
              <Button
                key={address}
                variant="outline"
                className="flex h-auto w-full items-center justify-start gap-3 p-4"
                onClick={() => selectExternalWallet(address)}
              >
                <Wallet className="h-5 w-5" />
                <div className="text-left">
                  <p className="font-medium">Use connected wallet</p>
                  <p className="text-xs text-muted-foreground">{shortenAddress(address)}</p>
                </div>
              </Button>
            ))}
            <Button
              variant="outline"
              className="flex h-auto w-full items-center justify-start gap-3 p-4"
              onClick={connectEmbeddedWallet}
            >
              <Wallet className="h-5 w-5" />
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
            >
              <Smartphone className="h-5 w-5" />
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
            {availableAccounts.length === 0 ? (
              <p className="text-sm">No eligible Lens profiles found.</p>
            ) : (
              availableAccounts.map((account) => (
                <Button
                  key={account.address}
                  variant="outline"
                  className="flex h-auto w-full items-center justify-start gap-3 p-3"
                  onClick={() => selectAccount(account)}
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
            <Button variant="ghost" className="w-full" onClick={chooseWallet}>
              Use a different wallet
            </Button>
          </div>
        ) : status === 'connecting' ? (
          <div role="status" className="flex items-center justify-center gap-2 py-8">
            <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
            Looking up Lens profiles for this wallet…
          </div>
        ) : status === 'authenticating' ? (
          <div role="status" className="flex items-center justify-center gap-2 py-8">
            <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
            Waiting for Lens sign-in…
          </div>
        ) : status === 'linked' && selectedAccount ? (
          <div className="space-y-4">
            <div role="status" className="flex items-center gap-3 rounded-md border p-3">
              <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-green-600 dark:text-green-400" />
              <div className="min-w-0">
                <p className="break-all font-medium">{selectedAccount.handle ?? shortenAddress(selectedAccount.address)}</p>
                {selectedAccount.handle && (
                  <p className="text-xs text-muted-foreground">{shortenAddress(selectedAccount.address)}</p>
                )}
              </div>
            </div>
            <Button className="w-full" onClick={closeConnectModal}>Done</Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
