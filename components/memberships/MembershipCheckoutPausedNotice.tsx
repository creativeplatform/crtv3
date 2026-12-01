import {
  MEMBERSHIP_CHECKOUT_PAUSED_MESSAGE,
  isMembershipCheckoutEnabled,
} from "@/lib/access/membership-checkout";
import { Alert, AlertDescription } from "@/components/ui/alert";

type MembershipCheckoutPausedNoticeProps = {
  className?: string;
};

export function MembershipCheckoutPausedNotice({
  className,
}: MembershipCheckoutPausedNoticeProps) {
  if (isMembershipCheckoutEnabled()) {
    return null;
  }

  return (
    <Alert className={className} data-testid="membership-checkout-paused">
      <AlertDescription>{MEMBERSHIP_CHECKOUT_PAUSED_MESSAGE}</AlertDescription>
    </Alert>
  );
}