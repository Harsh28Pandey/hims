import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env';
import { AccessTokenPayload } from '../middleware/auth';

let ioInstance: SocketIOServer | null = null;

export function attachRealtime(io: SocketIOServer): void {
  ioInstance = io;

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers?.authorization === 'string' &&
            socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : null;

    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }

    try {
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
      socket.data.auth = payload;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const auth = socket.data.auth as AccessTokenPayload | undefined;
    if (auth?.hospitalId) {
      socket.join(`hospital:${auth.hospitalId}`);
    }
  });
}

export function emitHospitalEvent(hospitalId: string, event: string, payload: unknown): void {
  if (!ioInstance || !hospitalId) return;
  ioInstance.to(`hospital:${hospitalId}`).emit(event, payload);
}
