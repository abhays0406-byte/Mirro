import type { User } from './index';
import type { BoardObjectStyle, BoardObjectType } from './board';

export type AIJobType = 'CLUSTER' | 'DIAGRAM' | 'SUMMARY';
export type AIJobStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface ClusterTheme {
  name: string;
  description: string;
  noteIds: string[];
  reasoning: string;
  suggestedNotes?: Array<{ text: string }>;
}

export interface ClusterResult {
  themes: ClusterTheme[];
}

export interface DiagramObjectSpec {
  id: string;
  type: Exclude<BoardObjectType, 'sticky'>;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  style?: BoardObjectStyle;
}

export interface DiagramResult {
  title: string;
  objects: DiagramObjectSpec[];
}

export interface SummaryActionItem {
  title: string;
  description: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  relatedObjectIds?: string[];
  suggestedOwner?: string | null;
  suggestedDeadline?: string | null;
}

export interface SummaryResult {
  overview: string;
  themes: string[];
  observations: string[];
  blockers: string[];
  openQuestions: string[];
  actionItems: SummaryActionItem[];
  nextSteps: string[];
}

export interface AIJob {
  id: string;
  boardId: string;
  workspaceId: string;
  requestedById: string;
  requestedBy?: User;
  type: AIJobType;
  status: AIJobStatus;
  progress: number;
  input: unknown;
  result: ClusterResult | DiagramResult | SummaryResult | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
