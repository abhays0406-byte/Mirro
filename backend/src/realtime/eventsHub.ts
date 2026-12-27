import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { assertBoardAccess } from '../utils/boardAccess.js';
import { verifyAccessToken } from '../utils/jwt.js';

interface EventClient {
  ws: WebSocket;
  userId: string;
  subscribedBoards: Set<string>;
}

class RealtimeEventsHub {
  private wss = new WebSocketServer({ noServer: true });
  private userSockets = new Map<string, Set<EventClient>>();
  private boardSubscribers = new Map<string, Set<EventClient>>();

  async handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const authHeader = req.headers.authorization;
      const token =
        url.searchParams.get('token') ||
        (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null);

      if (!token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      let userId: string;
      try {
        const decoded = verifyAccessToken(token);
        userId = decoded.sub;
      } catch {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.onConnection(ws, userId);
      });
    } catch {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  }

  private onConnection(ws: WebSocket, userId: string): void {
    const client: EventClient = {
      ws,
      userId,
      subscribedBoards: new Set(),
    };

    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(client);

    ws.on('message', async (raw: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const text = Array.isArray(raw)
          ? Buffer.concat(raw).toString('utf8')
          : raw instanceof ArrayBuffer
            ? Buffer.from(raw).toString('utf8')
            : raw.toString('utf8');

        const msg = JSON.parse(text) as { type?: string; boardId?: string };
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'subscribe_board' && typeof msg.boardId === 'string') {
          try {
            await assertBoardAccess(msg.boardId, client.userId);
            client.subscribedBoards.add(msg.boardId);
            let boardSet = this.boardSubscribers.get(msg.boardId);
            if (!boardSet) {
              boardSet = new Set();
              this.boardSubscribers.set(msg.boardId, boardSet);
            }
            boardSet.add(client);
            ws.send(JSON.stringify({ type: 'subscribed', boardId: msg.boardId }));
          } catch {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'FORBIDDEN',
                message: 'You do not have access to this board',
              })
            );
          }
        } else if (msg.type === 'unsubscribe_board' && typeof msg.boardId === 'string') {
          client.subscribedBoards.delete(msg.boardId);
          this.boardSubscribers.get(msg.boardId)?.delete(client);
        }
      } catch {
        // Ignore malformed JSON frames
      }
    });

    ws.on('close', () => {
      const userSet = this.userSockets.get(userId);
      if (userSet) {
        userSet.delete(client);
        if (userSet.size === 0) {
          this.userSockets.delete(userId);
        }
      }

      for (const boardId of client.subscribedBoards) {
        const boardSet = this.boardSubscribers.get(boardId);
        if (boardSet) {
          boardSet.delete(client);
          if (boardSet.size === 0) {
            this.boardSubscribers.delete(boardId);
          }
        }
      }
      client.subscribedBoards.clear();
    });
  }

  broadcastBoardEvent(boardId: string, type: string, payload: unknown): void {
    const subscribers = this.boardSubscribers.get(boardId);
    if (!subscribers || subscribers.size === 0) return;

    const frame = JSON.stringify({ type, payload });
    for (const client of subscribers) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(frame);
      }
    }
  }

  sendUserNotification(userId: string, notification: unknown, unreadCount: number): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets || sockets.size === 0) return;

    const frame = JSON.stringify({
      type: 'notification:created',
      payload: { notification, unreadCount },
    });
    for (const client of sockets) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(frame);
      }
    }
  }

  async shutdown(): Promise<void> {
    for (const set of this.userSockets.values()) {
      for (const client of set) {
        client.ws.close(1001, 'Server shutting down');
      }
    }
    this.userSockets.clear();
    this.boardSubscribers.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}

export const eventsHub = new RealtimeEventsHub();
