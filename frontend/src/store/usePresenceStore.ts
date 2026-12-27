import { create } from 'zustand';
import type { Role } from '../types';

export type ConnectionStatus = 'synced' | 'syncing' | 'offline' | 'reconnecting';

export interface RemoteCollaborator {
  clientId: number;
  userId: string;
  name: string;
  avatar: string | null;
  role: Role;
  color: string;
  cursor: { x: number; y: number } | null;
  selection: string[];
}

interface PresenceState {
  collaborators: RemoteCollaborator[];
  connectionStatus: ConnectionStatus;
  setCollaborators: (collaborators: RemoteCollaborator[]) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  reset: () => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  collaborators: [],
  connectionStatus: 'syncing',
  setCollaborators: (collaborators) => set({ collaborators }),
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  reset: () => set({ collaborators: [], connectionStatus: 'syncing' }),
}));
