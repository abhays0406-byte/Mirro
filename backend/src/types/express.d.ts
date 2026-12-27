import { Role } from '@prisma/client';
import { SafeUser } from '../utils/sanitize.js';

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
      workspaceRole?: Role;
    }
  }
}

export {};
