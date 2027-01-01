import type { CustomerInfo } from 'react-native-purchases';

import { formatDate } from '../lib/stats';

/** What the user has bought, as the upgrade screen describes it. */
export type OwnedPro = {
  /** A lifetime purchase: Pro never ends. */
  lifetime: boolean;
  /** When the current subscription period ends; null for lifetime. */
  untilMs: number | null;
  /** The subscription renews then; false once it's cancelled. */
  renews: boolean;
  trial: boolean;
  /** Google Play couldn't take the last payment. Pro carries on for a grace period. */
  billingIssue: boolean;
  /** A subscription is still active. With lifetime, the user may want to cancel it. */
  hasSubscription: boolean;
};

/** Null when the entitlement isn't active. */
export function ownedPro(info: CustomerInfo | null, entitlement: string): OwnedPro | null {
  const e = info?.entitlements.active[entitlement];
  if (!info || !e) return null;
  // RevenueCat reports the product that lasts longest, so a lifetime purchase shows no end date.
  const lifetime = e.expirationDateMillis === null;
  return {
    lifetime,
    untilMs: e.expirationDateMillis,
    renews: !lifetime && e.willRenew,
    trial: !lifetime && e.periodType === 'TRIAL',
    billingIssue: !lifetime && e.billingIssueDetectedAt !== null,
    hasSubscription: info.activeSubscriptions.length > 0,
  };
}

/** One line about the Pro the user bought: when it renews or ends. Null when there's nothing to say. */
export function ownedLine(o: OwnedPro): string | null {
  if (o.lifetime) {
    return o.hasSubscription ? 'Lifetime already covers Pro, so if a subscription is still on, you can cancel it.' : null;
  }
  if (o.billingIssue) return 'Google Play couldn’t take your last payment. Update your payment method to keep Pro.';
  if (!o.untilMs) return null;
  const on = formatDate(o.untilMs);
  if (o.trial) return o.renews ? `Free trial until ${on}, then your plan starts.` : `Free trial until ${on}. You won’t be charged.`;
  return o.renews ? `Renews on ${on}.` : `Cancelled. Pro ends on ${on}.`;
}
