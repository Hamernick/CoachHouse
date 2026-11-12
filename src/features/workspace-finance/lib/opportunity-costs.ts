import { z } from "zod"

const estimateAmount = z.number().int().min(0).max(100_000_000_000).nullable()
/** Private user assumptions; never evidence of eligibility or a funder's requirements. */
export const preparationEstimateSchema = z.strictObject({
  staffHoursHundredths: z.number().int().min(0).max(1_000_000).nullable(),
  hourlyRateCents: estimateAmount,
  cashMatchCents: estimateAmount,
  otherCostCents: estimateAmount,
  obligations: z.string().trim().max(2000),
})
export type PreparationEstimate = z.infer<typeof preparationEstimateSchema>

/** Integer arithmetic, rounded half up to cents. Blank inputs are unknown, never zero. */
export function calculatePreparationCost(input: PreparationEstimate) {
  const estimate = preparationEstimateSchema.parse(input)
  const laborCents = estimate.staffHoursHundredths === null || estimate.hourlyRateCents === null
    ? null : Number((BigInt(estimate.staffHoursHundredths) * BigInt(estimate.hourlyRateCents) + BigInt(50)) / BigInt(100))
  const totalCents = laborCents === null || estimate.cashMatchCents === null || estimate.otherCostCents === null
    ? null : laborCents + estimate.cashMatchCents + estimate.otherCostCents
  return { laborCents, totalCents }
}

export const opportunityCostsSchema = z.strictObject({
  currency: z.literal("USD"),
  items: z.array(z.strictObject({
    id: z.uuid(), title: z.string().trim().max(120),
    amountCents: z.number().int().min(0).max(100_000_000_000).nullable(),
    type: z.enum(["fixed", "variable"]),
  })).max(20),
}).refine(value => new Set(value.items.map(item => item.id)).size === value.items.length, "Each cost item needs a unique ID.")
export type OpportunityCosts = z.infer<typeof opportunityCostsSchema>
export function opportunityCostTotal(costs: OpportunityCosts): number | null {
  const priced = costs.items.filter(item => item.amountCents !== null)
  return priced.length ? priced.reduce((sum, item) => sum + (item.amountCents ?? 0), 0) : null
}
export function formatOpportunityCost(cents: number, currency = "USD") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100)
}
export function parseOpportunityCost(value: string): number | null | undefined {
  if (!value.trim()) return null
  if (!/^\d{1,10}(?:\.\d{0,2})?$/.test(value)) return undefined
  const [whole, fraction = ""] = value.split(".")
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  return cents <= 100_000_000_000 ? cents : undefined
}
