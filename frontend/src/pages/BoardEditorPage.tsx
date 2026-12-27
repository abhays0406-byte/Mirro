import type Konva from 'konva';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BottomBar } from '../components/canvas/BottomBar';
import { AIFacilitatorDrawer } from '../components/canvas/AIFacilitatorDrawer';
import { CommentsSidebar } from '../components/canvas/CommentsSidebar';
import { LeftToolbar } from '../components/canvas/LeftToolbar';
import { RightSidebar } from '../components/canvas/RightSidebar';
import { TopBar } from '../components/canvas/TopBar';
import { VersionHistoryDrawer } from '../components/canvas/VersionHistoryDrawer';
import { WhiteboardCanvas } from '../components/canvas/WhiteboardCanvas';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { useBoardStore } from '../store/useBoardStore';
import { useRealtimeEventsStore } from '../store/useRealtimeEventsStore';
import type { Board } from '../types/board';

function isTypingInInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function BoardEditorPage() {
  const { boardId } = useParams<{ boardId: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { showToast } = useToast();
  const stageRef = useRef<Konva.Stage | null>(null);

  const [board, setBoard] = useState<Board | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  const initBoard = useBoardStore((s) => s.initBoard);
  const disposeBoard = useBoardStore((s) => s.disposeBoard);
  const fitToScreen = useBoardStore((s) => s.fitToScreen);
  const focusObject = useBoardStore((s) => s.focusObject);

  const subscribeBoard = useRealtimeEventsStore((s) => s.subscribeBoard);
  const unsubscribeBoard = useRealtimeEventsStore((s) => s.unsubscribeBoard);
  const loadComments = useRealtimeEventsStore((s) => s.loadComments);

  const targetObjectId = searchParams.get('objectId');
  const targetCommentId = searchParams.get('commentId');

  useEffect(() => {
    if (!boardId) return;
    let active = true;

    (async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [boardRes, objectsRes] = await Promise.all([
          api.boards.get(boardId),
          api.boardObjects.list(boardId),
        ]);
        if (!active) return;

        setBoard(boardRes.board);
        const canEdit = Boolean(boardRes.board.permissions?.canEditBoards);
        initBoard(
          boardId,
          objectsRes.objects,
          canEdit,
          user ? { user, role: boardRes.board.myRole || 'VIEWER' } : undefined
        );

        subscribeBoard(boardId);
        void loadComments(boardId);

        if (targetCommentId) {
          setCommentsOpen(true);
        }

        if (targetObjectId) {
          setTimeout(() => {
            focusObject(targetObjectId, window.innerWidth, window.innerHeight - 56);
          }, 80);
        } else if (objectsRes.objects.length > 0) {
          setTimeout(() => {
            fitToScreen(window.innerWidth, window.innerHeight - 56);
          }, 50);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Failed to load board');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
      unsubscribeBoard(boardId);
      disposeBoard();
    };
  }, [boardId, initBoard, disposeBoard, fitToScreen, subscribeBoard, unsubscribeBoard, loadComments]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput(e.target)) return;

      const store = useBoardStore.getState();
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        store.copySelected();
        return;
      }

      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        store.pasteClipboard();
        return;
      }

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        store.duplicateSelected();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedIds.length > 0 && store.canEdit) {
          e.preventDefault();
          store.deleteSelected();
        }
        return;
      }

      if (mod || e.altKey) return;

      switch (e.key.toLowerCase()) {
        case 'v':
          store.setTool('select');
          break;
        case 'h':
          store.setTool('hand');
          break;
        case 'n':
          if (store.canEdit) store.setTool('sticky');
          break;
        case 't':
          if (store.canEdit) store.setTool('text');
          break;
        case 'r':
          if (store.canEdit) store.setTool('rectangle');
          break;
        case 'o':
          if (store.canEdit) store.setTool('ellipse');
          break;
        case 'c':
          if (store.canEdit) store.setTool('connector');
          break;
        case 'f':
          if (store.canEdit) store.setTool('frame');
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleRenameBoard = useCallback(
    async (newTitle: string) => {
      if (!boardId) return;
      try {
        const { board: updated } = await api.boards.update(boardId, { title: newTitle });
        setBoard((prev) => (prev ? { ...prev, title: updated.title } : updated));
        showToast('Board renamed', 'success');
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Failed to rename board', 'error');
      }
    },
    [boardId, showToast]
  );

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-slate-50 flex flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm font-medium text-slate-500">Opening whiteboard...</p>
      </div>
    );
  }

  if (error || !board) {
    return (
      <div className="h-screen w-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Unable to open board</h1>
          <p className="mt-2 text-sm text-slate-500">{error || 'Board not found'}</p>
          <Link
            to="/dashboard"
            className="mt-5 inline-flex items-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden">
      <TopBar
        board={board}
        stageRef={stageRef}
        onRenameBoard={handleRenameBoard}
        onOpenHistory={() => {
          setCommentsOpen(false);
          setAiOpen(false);
          setHistoryOpen(true);
        }}
        onToggleComments={() => {
          setHistoryOpen(false);
          setAiOpen(false);
          setCommentsOpen((prev) => !prev);
        }}
        onOpenAI={() => {
          setHistoryOpen(false);
          setCommentsOpen(false);
          setAiOpen(true);
        }}
      />
      <div className="relative flex-1 overflow-hidden">
        <WhiteboardCanvas stageRef={stageRef} onDimensionsChange={setStageSize} />
        <LeftToolbar />
        <RightSidebar />
        <BottomBar stageSize={stageSize} />
      </div>
      <VersionHistoryDrawer
        boardId={board.id}
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />
      <CommentsSidebar
        boardId={board.id}
        workspaceId={board.workspaceId}
        myRole={board.myRole || 'VIEWER'}
        stageSize={stageSize}
        isOpen={commentsOpen}
        initialCommentId={targetCommentId}
        onClose={() => setCommentsOpen(false)}
      />
      <AIFacilitatorDrawer
        boardId={board.id}
        myRole={board.myRole || 'VIEWER'}
        isOpen={aiOpen}
        onClose={() => setAiOpen(false)}
      />
    </div>
  );
}
