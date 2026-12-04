export async function listOrganizationAccessAction() {
  return { members: [], invites: [], requests: [], hasPaidTeamAccess: true, canInvite: true, canManageMembers: true }
}
async function unexpectedWrite() { throw new Error("Unexpected team access mutation") }
export {
  unexpectedWrite as createOrganizationInviteAction, unexpectedWrite as revokeOrganizationAccessRequestAction,
  unexpectedWrite as revokeOrganizationInviteAction, unexpectedWrite as createWorkspaceCollaborationInviteAction,
  unexpectedWrite as revokeWorkspaceCollaborationInviteAction, unexpectedWrite as removeOrganizationMemberAction,
  unexpectedWrite as setOrganizationAdminsCanInviteAction, unexpectedWrite as setOrganizationStaffCanManageCalendarAction,
  unexpectedWrite as updateOrganizationMemberRoleAction,
}
