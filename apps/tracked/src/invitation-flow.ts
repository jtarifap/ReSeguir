import type { AcceptInvitationRes, InvitationInfo } from '@ubicacion/shared';

export interface InvitationApi {
  getInvitation(token: string): Promise<InvitationInfo>;
  acceptInvitation(token: string, displayName: string): Promise<AcceptInvitationRes>;
}

export interface SecureTokenStore {
  save(deviceToken: string): Promise<void>;
  get(): Promise<string | null>;
  remove(): Promise<void>;
}

export type InvitationFlowState = {
  status: 'idle' | 'loading' | 'ready' | 'accepting' | 'accepted' | 'error';
  invitation?: InvitationInfo;
  error?: string;
};

export class InvitationFlow {
  state: InvitationFlowState = { status: 'idle' };
  private token: string | null = null;

  constructor(
    private readonly api: InvitationApi,
    private readonly store: SecureTokenStore,
  ) {}

  async load(token: string): Promise<InvitationInfo> {
    this.token = token;
    this.state = { status: 'loading' };
    try {
      const invitation = await this.api.getInvitation(token);
      this.state = { status: 'ready', invitation };
      return invitation;
    } catch (error) {
      this.state = { status: 'error', error: (error as Error).message };
      throw error;
    }
  }

  async accept(displayName: string, consentChecked: boolean): Promise<void> {
    if (!consentChecked) throw new Error('consent_required');
    const name = displayName.trim();
    if (!name || name.length > 80) throw new Error('invalid_display_name');
    if (this.state.status !== 'ready' || !this.token) throw new Error('invitation_not_ready');

    this.state = { status: 'accepting', invitation: this.state.invitation };
    try {
      const accepted = await this.api.acceptInvitation(this.token, name);
      await this.store.save(accepted.deviceToken);
      this.state = { status: 'accepted', invitation: this.state.invitation };
    } catch (error) {
      this.state = {
        status: 'error',
        invitation: this.state.invitation,
        error: (error as Error).message,
      };
      throw error;
    }
  }
}
