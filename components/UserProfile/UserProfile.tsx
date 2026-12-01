"use client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NextPage } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useUser } from "@/lib/wallet/react";
import { GuardLoadingFallback } from "@/components/auth/GuardLoadingFallback";
import { userToAccount } from "@/lib/types/account";
import { ListUploadedAssets } from "@/components/UserProfile/list-uploaded-assets/ListUploadedAssets";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import MemberCard from "./MemberCard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FaExclamationTriangle } from "react-icons/fa";
import { useMembershipContext } from "@/lib/context/MembershipContext";
import type { MembershipDetails } from "@/lib/hooks/unlock/useMembershipVerification";
import { MeTokensSection } from "./MeTokensSection";
import { UserDisplay } from "@/components/User/UserDisplay";
import { CreativeFinanceTab } from "./CreativeFinanceTab";
import { MembershipHome } from "@/components/memberships/MembershipHome";
import { MembershipPassRows } from "./MembershipPassRows";
import { isValidProfileTab, type ProfileTab } from "@/lib/utils/profile-urls";
import { Skeleton } from "@/components/ui/skeleton";
import { CreatorAnalyticsTab } from "./CreatorAnalyticsTab";
import { ProfileGoLiveButton } from "@/components/Live/ProfileGoLiveButton";
import { usePassCancelAcknowledgements } from "@/lib/hooks/usePassCancelAcknowledgements";
import { showMembershipTabSkeleton } from "@/lib/hooks/unlock/showMembershipTabSkeleton";
import { buildActivePassCancelKeys } from "@/lib/access/pass-cancel-acknowledgements";
import { isMembershipCheckoutEnabled } from "@/lib/access/membership-checkout";

const MEMBERSHIP_ERROR_MESSAGES: Record<string, string> = {
  LOCK_NOT_FOUND: "Unable to verify membership. Please try again later.",
  BALANCE_CHECK_ERROR: "Unable to check membership status. Please try again later.",
  MEMBERSHIP_CHECK_ERROR: "Error verifying membership. Please try again later.",
  INVALID_ADDRESS: "Invalid wallet address. Please reconnect your wallet.",
  NO_VALID_ADDRESS: "Please connect your wallet to verify membership.",
  PROVIDER_ERROR: "Network connection error. Please try again later.",
  LOCK_FETCH_ERROR: "Unable to fetch membership details. Basic verification will continue.",
  DEFAULT: "An error occurred while verifying membership.",
};

function ProfilePageGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { ready, authenticated } = usePrivy();
  const activeAccount = useUser();
  const account = userToAccount(activeAccount);

  useEffect(() => {
    // Relaxed guard to prevent aggressive redirects
    // if (!account?.address && typeof window !== "undefined") router.replace("/");
  }, [account?.address, router]);

  if (!ready) {
    return (
      <GuardLoadingFallback isLoading allowBypass message="Loading your session…">
        {null}
      </GuardLoadingFallback>
    );
  }

  if (!authenticated) return null;

  if (!account?.address) {
    return (
      <GuardLoadingFallback isLoading allowBypass message="Loading your session…">
        {null}
      </GuardLoadingFallback>
    );
  }
  return <>{children}</>;
}

interface ProfilePageProps {
  targetAddress?: string;
}

const ProfilePage: NextPage<ProfilePageProps> = ({ targetAddress }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const membership = useMembershipContext();
  const {
    isLoading: membershipLoading,
    error: membershipError,
    membershipDetails,
    walletAddress,
    walletType,
    refetch: refetchMembership,
  } = membership;

  const tabParam = searchParams.get("tab");
  const initialTab = isValidProfileTab(tabParam) ? tabParam : "Uploads";
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);

  useEffect(() => {
    if (isValidProfileTab(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  // Use targetAddress if provided, otherwise use the membership walletAddress
  const displayAddress = targetAddress || walletAddress;

  const handleTabChange = (value: string) => {
    if (!isValidProfileTab(value)) return;
    setActiveTab(value);
    if (!displayAddress) return;
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (value !== "Uploads") {
      params.set("tab", value);
    } else {
      params.delete("tab");
    }
    const query = params.toString();
    router.replace(
      `/profile/${displayAddress}${query ? `?${query}` : ""}`,
      { scroll: false }
    );
  };

  const switchToFinanceTab = () => {
    handleTabChange("Finance");
  };

  const validMemberships = (
    (membershipDetails as MembershipDetails[] | undefined)?.filter(
      (m: MembershipDetails) => m.isValid
    ) ?? []
  );
  const primaryMembership = validMemberships[0];
  const membershipTabLoading = showMembershipTabSkeleton(
    membershipLoading,
    validMemberships.length > 0,
  );
  const activePassCancelKeys = useMemo((): Set<string> => {
    if (!walletAddress) {
      return new Set<string>();
    }
    return buildActivePassCancelKeys(walletAddress, validMemberships);
  }, [walletAddress, validMemberships]);

  const { cancelledPassKeys, acknowledgePassCancel, cancelControlsReady } =
    usePassCancelAcknowledgements(walletAddress, activePassCancelKeys);

  const handlePassCancelConfirm = useCallback(
    async (passKey: string) => {
      acknowledgePassCancel(passKey);
      await refetchMembership();
    },
    [acknowledgePassCancel, refetchMembership],
  );

  const membershipErrorMessage = membershipError
    ? MEMBERSHIP_ERROR_MESSAGES[membershipError.code] ??
      MEMBERSHIP_ERROR_MESSAGES.DEFAULT
    : null;

  return (
    <ProfilePageGuard>
      <div className="container mx-auto px-4 py-8">
        {/* Profile Header */}
        {displayAddress && (
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <UserDisplay
              address={displayAddress}
              avatarSize="lg"
              showAddress={true}
              clickable={false}
              variant="inline"
            />
            <ProfileGoLiveButton profileAddress={displayAddress} />
          </div>
        )}
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="flex h-auto min-h-10 w-full items-start justify-start gap-1 rounded-lg bg-muted p-1 overflow-x-auto">
            <TabsTrigger
              value="Uploads"
              className="flex-shrink-0 rounded-md px-3 py-2 text-sm font-medium"
            >
              Uploads
            </TabsTrigger>
            <TabsTrigger
              value="Analytics"
              className="flex-shrink-0 rounded-md px-3 py-2 text-sm font-medium"
            >
              Analytics
            </TabsTrigger>
            <TabsTrigger
              value="MeTokens"
              className="flex-shrink-0 rounded-md px-3 py-2 text-sm font-medium"
            >
              MeTokens
            </TabsTrigger>
            <TabsTrigger
              value="Finance"
              className="flex-shrink-0 rounded-md px-3 py-2 text-sm font-medium"
            >
              Finance
            </TabsTrigger>
            <TabsTrigger
              value="Membership"
              className="flex-shrink-0 rounded-md px-3 py-2 text-sm font-medium"
            >
              Membership
            </TabsTrigger>
          </TabsList>

          <div className="mt-6">
            <TabsContent value="Uploads">
              <Card>
                <CardHeader className="space-y-1">
                  <CardTitle className="text-2xl">Uploads History</CardTitle>
                  <CardDescription>
                    View and manage your uploaded videos
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Link
                    href="/upload"
                    className={`inline-flex items-center rounded-md bg-primary px-4 py-2 
                      text-sm font-medium text-primary-foreground hover:bg-primary/90`}
                  >
                    Upload New Video
                  </Link>
                  <div className="mt-6">
                    {displayAddress && (
                      <ListUploadedAssets
                        activeAccount={{
                          address: displayAddress,
                          type: walletType ?? "eoa",
                        }}
                      />
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="Analytics">
              <CreatorAnalyticsTab />
            </TabsContent>

            <TabsContent value="MeTokens">
              <MeTokensSection walletAddress={displayAddress} />
            </TabsContent>

            <TabsContent value="Finance">
              <CreativeFinanceTab />
            </TabsContent>

            {/* Membership Tab Content */}
            <TabsContent value="Membership">
              {membershipTabLoading ? (
                <div className="space-y-4">
                  <Skeleton className="h-8 w-48" />
                  <Skeleton className="h-32 w-full" />
                  <Skeleton className="h-64 w-full" />
                </div>
              ) : membershipErrorMessage ? (
                <Alert variant="destructive" className="mb-4">
                  <FaExclamationTriangle className="h-4 w-4" />
                  <AlertTitle>Membership verification failed</AlertTitle>
                  <AlertDescription>{membershipErrorMessage}</AlertDescription>
                </Alert>
              ) : primaryMembership ? (
                <Card>
                  <CardHeader className="space-y-1">
                    <CardTitle className="text-2xl">Membership</CardTitle>
                    <CardDescription>
                      Manage your pass details and benefits
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <MembershipPassRows
                      passes={validMemberships}
                      walletAddress={walletAddress ?? ""}
                      cancelledPassKeys={cancelledPassKeys}
                      cancelControlsReady={cancelControlsReady}
                      onPassCancelConfirm={handlePassCancelConfirm}
                      onRenewScroll={
                        isMembershipCheckoutEnabled()
                          ? () => {
                              const element = document.getElementById(
                                "membership-renewal-options",
                              );
                              if (element) {
                                element.scrollIntoView({ behavior: "smooth" });
                              }
                            }
                          : undefined
                      }
                    />

                    <div id="membership-renewal-options" className="space-y-4 pt-4 border-t">
                      {isMembershipCheckoutEnabled() ? (
                        <h3 className="text-lg font-medium">Buy again or upgrade</h3>
                      ) : null}
                      <MembershipHome
                        currentMembershipAddress={primaryMembership.address}
                        onPurchaseSuccess={refetchMembership}
                        onSwitchToFinanceTab={switchToFinanceTab}
                      />
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <MembershipHome
                  onPurchaseSuccess={refetchMembership}
                  onSwitchToFinanceTab={switchToFinanceTab}
                />
              )}
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </ProfilePageGuard>
  );
};

export default ProfilePage;

export { ProfilePageGuard };
