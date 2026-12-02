// Tipos compartidos entre servidor, panel web y app del seguido.

export type ShareStatus = 'active' | 'paused' | 'revoked';

export interface LocationPoint {
  lat: number;
  lng: number;
  accuracy?: number;   // metros
  battery?: number;    // 0-100
  recordedAt: string;  // ISO 8601
}

export interface TrackedPerson {
  id: string;
  displayName: string;
  status: ShareStatus;
  last?: LocationPoint;
}

// Invitaciones
export interface CreateInvitationReq { label: string }
export interface CreateInvitationRes { url: string; expiresAt: string }
export interface InvitationInfo { ownerName: string; label: string }
export interface AcceptInvitationReq { displayName: string }
export interface AcceptInvitationRes {
  deviceToken: string;      // se guarda en almacenamiento seguro del móvil
  intervalSeconds: number;
  ownerName: string;
}

// Ubicaciones
export interface PostLocationsReq { points: LocationPoint[] }

// Mensajes WebSocket (servidor -> panel)
export type WsMessage =
  | { type: 'location'; trackedId: string; point: LocationPoint }
  | { type: 'status'; trackedId: string; status: ShareStatus };

// Autenticación (owner): registro / login -> JWT
export interface RegisterOwnerReq { email: string; password: string; name: string }
export interface LoginOwnerReq { email: string; password: string }
export interface AuthRes { token: string; ownerId: string }
