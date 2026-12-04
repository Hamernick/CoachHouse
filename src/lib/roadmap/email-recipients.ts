import { z } from "zod"

// Draft text may include names, address lists, and unfinished addresses.
const addressLine = z.string().trim().max(1000).regex(/^[^\r\n\u2028\u2029]*$/u)
export const emailRecipientsSchema = z.strictObject({
  from: addressLine,
  to: addressLine,
  cc: addressLine,
  bcc: addressLine,
})
export type EmailRecipients = z.infer<typeof emailRecipientsSchema>
