// Gemini's App Store has shown higher-priced 2 TB entries without an exposed
// billing period. The same-name Google One entries in these storefronts are
// about one tenth of the price. Do not infer annual or substitute the other
// app's value. These thresholds quarantine the observed ambiguous price band.
export const geminiPlus2TbMonthlyReviewThresholds = {
  CO: 44900000,
  TW: 329000,
} as const;

export function isAmbiguousGeminiMonthlyPrice(input: {
  providerSlug: string;
  storefront: string | null;
  rawPlanName: string;
  billingPeriod: string | null;
  amountMinor: number | null;
}): boolean {
  const storefront = input.storefront?.toUpperCase();
  return (
    input.providerSlug === "gemini" &&
    input.billingPeriod === "month" &&
    /^google ai plus\s*\(\s*2\s*tb\s*\)$/i.test(input.rawPlanName.trim()) &&
    input.amountMinor !== null &&
    ((storefront === "CO" &&
      input.amountMinor >= geminiPlus2TbMonthlyReviewThresholds.CO) ||
      (storefront === "TW" &&
        input.amountMinor >= geminiPlus2TbMonthlyReviewThresholds.TW))
  );
}
