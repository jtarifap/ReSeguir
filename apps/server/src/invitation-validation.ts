const MAX_INVITATION_TEXT_LENGTH = 80;

function isValidInvitationText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= MAX_INVITATION_TEXT_LENGTH;
}

export const validateInvitationLabel = isValidInvitationText;
export const validateDisplayName = isValidInvitationText;
