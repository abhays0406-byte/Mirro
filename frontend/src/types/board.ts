import type { Role, User, WorkspacePermissions } from './index';

export type BoardObjectType =
  | 'sticky'
  | 'rectangle'
  | 'ellipse'
  | 'text'
  | 'connector'
  | 'frame';

export type ToolType = 'select' | 'hand' | BoardObjectType;

export interface BoardObjectStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  textAlign?: 'left' | 'center' | 'right';
  textColor?: string;
  opacity?: number;
  cornerRadius?: number;
  // Connector-specific properties
  arrowEnd?: boolean;
  startObjectId?: string | null;
  endObjectId?: string | null;
  endX?: number;
  endY?: number;
}

export interface BoardObject {
  id: string;
  boardId: string;
  type: BoardObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  zIndex: number;
  style: BoardObjectStyle;
  createdAt: string;
  updatedAt: string;
}

export interface Board {
  id: string;
  workspaceId: string;
  workspace?: { id: string; name: string };
  title: string;
  createdById: string;
  createdBy: User;
  thumbnailData: string | null;
  objectCount?: number;
  previewObjects?: BoardObject[];
  myRole?: Role;
  permissions?: WorkspacePermissions;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryCommand {
  label: string;
  before: Record<string, BoardObject | null>;
  after: Record<string, BoardObject | null>;
}

export type VersionKind = 'MANUAL' | 'AUTO' | 'RESTORE';

export interface BoardVersion {
  id: string;
  boardId: string;
  snapshotId: string;
  label: string;
  description: string | null;
  kind: VersionKind;
  sequence: number;
  objectCount: number;
  createdAt: string;
  createdBy: User;
}
