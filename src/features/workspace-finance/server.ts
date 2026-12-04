import "server-only"
export { opportunitySourcesSchema, readOpportunitySources, sourceKey } from "./lib/opportunity-sources"
export type { OpportunitySource, OpportunitySourceOption } from "./lib/opportunity-sources"
export { opportunityReportSchema, readOpportunityReport, opportunityReportSources } from "./lib/opportunity-report"
export type { OpportunityReport } from "./lib/opportunity-report"
export type { WorkspaceFinanceOpportunityInput } from "./types"
export { loadOpportunitySourceOptions } from "./server/opportunity-sources"

export { mapOrganizationFinanceOpportunity, loadOrganizationFinanceOpportunities } from "./server/opportunities"

export { opportunityCalendarEvents } from "./lib/opportunity-calendar"

export { loadChatFundingComparison, refreshSavedChatFundingComparison } from "./server/chat-funding-comparison"
export { discoverOfficialOpportunities } from "./server/opportunity-discovery"
export { decideChatFundingMatch } from "./server/chat-funding-decision"
export { addChatFundingOpportunityToWork } from "./server/chat-funding-work"
export type { ResourceOpportunityMatch } from "./matching-types"
export { opportunityValueLabel } from "./lib/opportunity-matching"
