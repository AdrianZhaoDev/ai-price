import { geminiPlus2TbMonthlyReviewThresholds } from "@/lib/collectors/app-store-comparability";
import { and, desc, eq, exists, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { unstable_cache } from "next/cache";
import { getReadDatabase, isReadDatabaseConfigured } from "@/lib/db/client";
import {
  plans,
  priceChangeEvents,
  priceObservations,
  products,
  sources,
} from "@/lib/db/schema";
import { PRICING_PAGE_CACHE_TAG } from "./page-cache";
import type { SubscriptionHistory } from "./history-types";

export const SUBSCRIPTION_HISTORY_LIMIT = 100;

export const loadSubscriptionHistory = unstable_cache(
  async (providerId = ""): Promise<SubscriptionHistory> => {
    if (!isReadDatabaseConfigured())
      return {
        available: false,
        limit: SUBSCRIPTION_HISTORY_LIMIT,
        events: [],
      };
    const previous = alias(priceObservations, "previous_price");
    const current = alias(priceObservations, "current_price");
    const alternate = alias(priceObservations, "alternate_period");
    const alternateSource = alias(sources, "alternate_source");
    // A label used for multiple periods in this product's App Store records
    // is demonstrably ambiguous. Evidence can come from another storefront;
    // a single response is not guaranteed to include all available purchases.
    const recordedPeriodAmbiguity = getReadDatabase()
      .select({ id: alternate.id })
      .from(alternate)
      .innerJoin(alternateSource, eq(alternateSource.id, alternate.sourceId))
      .where(
        and(
          eq(alternateSource.productId, products.id),
          eq(alternateSource.type, "app_store"),
          sql`lower(btrim(${alternate.rawPlanName})) in (
            lower(btrim(${previous.rawPlanName})), lower(btrim(${current.rawPlanName}))
          )`,
          ne(alternate.billingPeriod, current.billingPeriod),
        ),
      );
    const rows = await getReadDatabase()
      .select({
        id: priceChangeEvents.id,
        providerId: products.slug,
        providerName: products.name,
        planId: plans.canonicalSlug,
        planName: plans.name,
        regionCode: current.storefront,
        regionName: current.region,
        currency: current.currency,
        previousAmountMinor: previous.amountMinor,
        currentAmountMinor: current.amountMinor,
        previousDisplayPrice: previous.displayPrice,
        currentDisplayPrice: current.displayPrice,
        billingPeriod: current.billingPeriod,
        confirmedAt: priceChangeEvents.createdAt,
        sourceUrl: sources.url,
      })
      .from(priceChangeEvents)
      .innerJoin(
        previous,
        eq(previous.id, priceChangeEvents.previousObservationId),
      )
      .innerJoin(
        current,
        eq(current.id, priceChangeEvents.currentObservationId),
      )
      .innerJoin(plans, eq(plans.id, priceChangeEvents.planId))
      .innerJoin(products, eq(products.id, plans.productId))
      .innerJoin(sources, eq(sources.id, current.sourceId))
      .where(
        and(
          ne(products.mode, "api"),
          eq(products.enabled, true),
          eq(sources.enabled, true),
          providerId ? eq(products.slug, providerId) : undefined,
          eq(previous.currency, current.currency),
          eq(previous.billingPeriod, current.billingPeriod),
          eq(previous.sourceId, current.sourceId),
          sql`${previous.storefront} is not distinct from ${current.storefront}`,
          sql`${previous.amountMinor} >= 0 and ${current.amountMinor} >= 0`,
          ne(previous.amountMinor, current.amountMinor),
          // Credit packs were sometimes stored with name and price swapped.
          sql`not (
            ${sources.type} = 'app_store'
            and concat_ws(' ', ${previous.rawPlanName}, ${previous.displayPrice},
              ${current.rawPlanName}, ${current.displayPrice}) ~* '[[:<:]]credits?[[:>:]]'
          )`,
          // Same-name high-tier Gemini quotes without verified periods are
          // excluded even if the archived data lacks an alternate-period row.
          sql`not coalesce((
            ${sources.type} = 'app_store'
            and ${products.slug} = 'gemini'
            and ${current.billingPeriod} = 'month'
            and (
              lower(regexp_replace(${previous.rawPlanName}, '[[:space:]]', '', 'g')) = 'googleaiplus(2tb)'
              or lower(regexp_replace(${current.rawPlanName}, '[[:space:]]', '', 'g')) = 'googleaiplus(2tb)'
            )
            and (
              (${current.storefront} = 'CO' and greatest(${previous.amountMinor}, ${current.amountMinor}) >= ${geminiPlus2TbMonthlyReviewThresholds.CO})
              or (${current.storefront} = 'TW' and greatest(${previous.amountMinor}, ${current.amountMinor}) >= ${geminiPlus2TbMonthlyReviewThresholds.TW})
            )
          ), false)`,
          // A changed explicit Pro tier is a different product, regardless
          // of the canonical plan assigned by a historical parser.
          sql`not coalesce((
            ${sources.type} = 'app_store'
            and ${products.slug} = 'chatgpt'
            and substring(lower(${previous.rawPlanName}) from 'pro[[:space:]]+(100|200|500)[[:>:]]')
              <> substring(lower(${current.rawPlanName}) from 'pro[[:space:]]+(100|200|500)[[:>:]]')
          ), false)`,
          // The collector uses the same 6x threshold to infer annual prices
          // when both prices occur in one response. Across responses the period
          // can remain ambiguous, even after two matching price observations.
          sql`not (
            ${sources.type} = 'app_store'
            and ${previous.amountMinor} > 0 and ${current.amountMinor} > 0
            and greatest(${previous.amountMinor}, ${current.amountMinor}) >=
              least(${previous.amountMinor}, ${current.amountMinor}) * 6
            and ${exists(recordedPeriodAmbiguity)}
          )`,
        ),
      )
      .orderBy(desc(priceChangeEvents.createdAt), priceChangeEvents.id)
      .limit(SUBSCRIPTION_HISTORY_LIMIT);
    return {
      available: true,
      limit: SUBSCRIPTION_HISTORY_LIMIT,
      events: rows.map((row) => ({
        ...row,
        previousAmountMinor: row.previousAmountMinor!,
        currentAmountMinor: row.currentAmountMinor!,
        confirmedAt: row.confirmedAt.toISOString(),
      })),
    };
  },
  ["subscription-price-history-v5"],
  { tags: [PRICING_PAGE_CACHE_TAG], revalidate: 900 },
);
