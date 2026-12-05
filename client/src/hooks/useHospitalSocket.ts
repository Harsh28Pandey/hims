import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { getAccessToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function useHospitalSocket() {
  const { user } = useAuth();
  const qc = useQueryClient();

  useEffect(() => {
    if (!user || !user.hospitalId) return;
    const token = getAccessToken();
    if (!token) return;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;
    const socket: Socket = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling']
    });

    socket.on('opd:updated', () => {
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
      qc.invalidateQueries({ queryKey: ['hospital-overview'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    });

    socket.on('bed:updated', () => {
      qc.invalidateQueries({ queryKey: ['ipd-bed-map'] });
      qc.invalidateQueries({ queryKey: ['ipd-admissions'] });
      qc.invalidateQueries({ queryKey: ['hospital-overview'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    });

    socket.on('appointment:updated', () => {
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    });

    socket.on('lab:updated', () => {
      qc.invalidateQueries({ queryKey: ['lab-orders'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    });

    socket.on('billing:updated', () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    });

    socket.on('dashboard:updated', () => {
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      qc.invalidateQueries({ queryKey: ['hospital-overview'] });
    });

    return () => {
      socket.disconnect();
    };
  }, [user, qc]);
}
