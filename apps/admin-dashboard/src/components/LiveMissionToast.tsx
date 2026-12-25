'use client';
import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { supabase } from '../lib/supabase';
import Link from 'next/link';

interface ToastItem {
  id: string;
  type: 'ACCEPTED' | 'REJECTED' | 'DISPATCHED' | 'NEW_ORDER' | 'NEW_PACKAGE' | 'PACKAGE_UPDATE';
  title: string;
  message: string;
  orderId?: string;
  orderNumber?: string;
  driverName?: string;
  href?: string;
  createdAt: number;
}

function playAdminNotificationChime(urgent = false) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = urgent ? [880, 1046.5] : [659.25, 880];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.12);
      gain.gain.setValueAtTime(0.08, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.26);
    });
  } catch { /* ignore audio autoplay restrictions */ }
}

function sendBrowserNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch { /* ignore */ }
  }
}

export default function LiveMissionToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = (toast: Omit<ToastItem, 'id' | 'createdAt'>, opts?: { chime?: boolean; urgent?: boolean; desktop?: boolean }) => {
    const newToast: ToastItem = {
      ...toast,
      id: Math.random().toString(36).slice(2, 9),
      createdAt: Date.now(),
    };
    setToasts(prev => [newToast, ...prev.slice(0, 4)]);
    if (opts?.chime !== false) {
      playAdminNotificationChime(Boolean(opts?.urgent));
    }
    if (opts?.desktop !== false) {
      sendBrowserNotification(toast.title, toast.message);
    }

    // Auto-dismiss apre 8 segonn
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== newToast.id));
    }, 8000);
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';
    let socket: Socket | null = null;

    try {
      socket = io(BACKEND_URL, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1500,
      });

      socket.on('connect', () => {
        socket?.emit('admin:join');
        socket?.emit('admin:join_dispatch');
      });

      // LÃ¨ chofÃ¨ aksepte misyon
      socket.on('admin:mission_accepted', (data: any) => {
        addToast({
          type: 'ACCEPTED',
          title: 'ðŸŽ‰ CHOFÃˆ A AKSEPTE KOUS LA !',
          message: data.message || `ChofÃ¨ ${data.driverName || 'a'} aksepte kÃ²mand #${data.orderNumber || data.orderId?.slice(0, 8)} avÃ¨k siksÃ¨.`,
          orderId: data.orderId,
          orderNumber: data.orderNumber,
          driverName: data.driverName,
        });
      });

      // LÃ¨ chofÃ¨ refize misyon
      socket.on('admin:mission_rejected', (data: any) => {
        addToast({
          type: 'REJECTED',
          title: 'âš ï¸ CHOFÃˆ A PA AKSEPTE KOUS LA',
          message: data.message || `ChofÃ¨ a refize kÃ²mand #${data.orderNumber || data.orderId?.slice(0, 8)}. Li retounen nan dispatch.`,
          orderId: data.orderId,
          orderNumber: data.orderNumber,
        });
      });

      // LÃ¨ admin voye yon nouvo alÃ¨t bay chofÃ¨
      socket.on('admin:mission_dispatched', (data: any) => {
        const num = data.missionData?.orderNumber || data.missionData?.orderId?.slice(0, 8) || '';
        addToast({
          type: 'DISPATCHED',
          title: 'ðŸ“¡ ALÃˆT VOYE BAY CHOFÃˆ',
          message: `KÃ²mand #${num} voye sou telefÃ²n chofÃ¨ a. Ap tann li aksepte (25s)...`,
          orderId: data.missionData?.orderId,
          orderNumber: num,
        });
      });
    } catch (e) {
      console.warn('LiveMissionToast socket connection error:', e);
    }

    // Supabase Realtime backup (Orders + Packages)
    const channel = supabase.channel('global-toast-channel')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, (payload: any) => {
        const ordNum = payload?.new?.orderNumber || payload?.new?.id?.slice(0, 8) || '';
        const total = payload?.new?.totalAmount ?? payload?.new?.total ?? '';
        addToast({
          type: 'NEW_ORDER',
          title: 'Nouvo KÃ²mand Rive!',
          message: `KÃ²mand #${ordNum}${total ? ` (${total} HTG)` : ''} fenk antre nan sistÃ¨m lan.`,
          orderId: payload?.new?.id,
          orderNumber: ordNum,
          href: '/dashboard/orders',
        }, { urgent: true });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (payload: any) => {
        const st = payload?.new?.status;
        const oldSt = payload?.old?.status;
        if (st === oldSt) return;
        const ordNum = payload?.new?.orderNumber || payload?.new?.id?.slice(0, 8);
        if (st === 'DRIVER_ASSIGNED' || st === 'DRIVER_ARRIVING') {
          addToast({
            type: 'ACCEPTED',
            title: 'ChofÃ¨ Asiyen AvÃ¨k SiksÃ¨',
            message: `KÃ²mand #${ordNum} gen yon kousye ki konfime kous la.`,
            orderId: payload?.new?.id,
            orderNumber: ordNum,
            href: `/dashboard/dispatch?orderId=${payload?.new?.id}`,
          });
        } else if (st === 'DELIVERED') {
          addToast({
            type: 'ACCEPTED',
            title: 'KÃ²mand Livre!',
            message: `KÃ²mand #${ordNum} konfime kÃ²m livre.`,
            orderId: payload?.new?.id,
            orderNumber: ordNum,
            href: '/dashboard/orders',
          });
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'package_deliveries' }, (payload: any) => {
        const code = payload?.new?.order_number || payload?.new?.id?.slice(0, 8) || '';
        const sender = payload?.new?.pickup_contact_name || payload?.new?.customer_name || 'Kliyan';
        addToast({
          type: 'NEW_PACKAGE',
          title: 'Nouvo Koli Anrejistre!',
          message: `Koli #${code} soti nan ${sender} ap tann livrÃ¨.`,
          orderId: payload?.new?.id,
          orderNumber: code,
          href: '/dashboard/packages',
        }, { urgent: true });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'package_deliveries' }, (payload: any) => {
        const st = payload?.new?.status;
        const oldSt = payload?.old?.status;
        if (st === oldSt) return;
        const code = payload?.new?.order_number || payload?.new?.id?.slice(0, 8) || '';
        if (st === 'PICKED_UP' || st === 'DELIVERED' || st === 'DRIVER_ASSIGNED') {
          const msgMap: Record<string, string> = {
            DRIVER_ASSIGNED: `LivrÃ¨ asiyen pou koli #${code}.`,
            PICKED_UP: `LivrÃ¨ a ranmase koli #${code}.`,
            DELIVERED: `Koli #${code} livre bay destinatÃ¨ a!`,
          };
          addToast({
            type: 'PACKAGE_UPDATE',
            title: 'Mizajou Koli',
            message: msgMap[st] || `Koli #${code}: ${st}`,
            orderId: payload?.new?.id,
            orderNumber: code,
            href: '/dashboard/packages',
          });
        }
      })
      .subscribe();

    return () => {
      socket?.disconnect();
      supabase.removeChannel(channel);
    };
  }, []); // eslint-disable-line

  if (toasts.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: '20px',
        right: '24px',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        maxWidth: '420px',
        width: '100%',
        pointerEvents: 'none',
      }}
    >
      {toasts.map(toast => {
        const isAccepted = toast.type === 'ACCEPTED';
        const isRejected = toast.type === 'REJECTED';
        const isUrgentNew = toast.type === 'NEW_ORDER' || toast.type === 'NEW_PACKAGE';
        const borderColor = isAccepted ? '#10b981' : isRejected ? '#4F46E5' : isUrgentNew ? '#FF6600' : '#3b82f6';
        const bgColor = isAccepted ? '#F0FDF4' : isRejected ? '#FFF1F0' : isUrgentNew ? '#FFF7ED' : '#EFF6FF';
        const iconBg = isAccepted ? 'rgba(16,185,129,0.12)' : isRejected ? 'rgba(79, 70, 229,0.10)' : isUrgentNew ? 'rgba(255,102,0,0.12)' : 'rgba(59,130,246,0.10)';
        const iconColor = isAccepted ? '#10b981' : isRejected ? '#4F46E5' : isUrgentNew ? '#EA580C' : '#3b82f6';
        const titleColor = isAccepted ? '#065F46' : isRejected ? '#7F1D1D' : isUrgentNew ? '#9A3412' : '#1E3A8A';
        const textColor = isAccepted ? '#047857' : isRejected ? '#991B1B' : isUrgentNew ? '#C2410C' : '#1D4ED8';

        return (
          <div
            key={toast.id}
            style={{
              pointerEvents: 'auto',
              background: bgColor,
              border: `1.5px solid ${borderColor}`,
              boxShadow: `0 8px 24px rgba(0,0,0,0.10), 0 0 0 1px ${borderColor}22`,
              borderRadius: '14px',
              padding: '14px 18px',
              color: titleColor,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '12px',
              backdropFilter: 'blur(8px)',
              animation: 'slideInRight 0.35s ease-out',
            }}
          >
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: iconBg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '18px',
                  flexShrink: 0,
                  fontWeight: 'bold',
                  color: iconColor,
                  border: `1px solid ${borderColor}33`,
                }}
              >
                {isAccepted ? 'âœ“' : isRejected ? 'âœ•' : 'ðŸ“¡'}
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, letterSpacing: '0.3px', marginBottom: '3px', color: titleColor }}>
                  {toast.title}
                </div>
                <div style={{ fontSize: '12.5px', color: textColor, lineHeight: '1.4' }}>
                  {toast.message}
                </div>
                {toast.orderId && (
                  <div style={{ marginTop: '8px' }}>
                    <Link
                      href={toast.href || `/dashboard/dispatch?orderId=${toast.orderId}`}
                      style={{
                        display: 'inline-block',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        background: iconBg,
                        color: iconColor,
                        padding: '3px 10px',
                        borderRadius: '6px',
                        textDecoration: 'none',
                        border: `1px solid ${borderColor}44`,
                      }}
                    >
                      WÃ¨ nan Dispatch â†’
                    </Link>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}
              style={{
                background: 'rgba(0,0,0,0.06)',
                border: '1px solid rgba(0,0,0,0.08)',
                color: titleColor,
                fontSize: '16px',
                cursor: 'pointer',
                padding: '4px 8px',
                lineHeight: 1,
                borderRadius: '6px',
                flexShrink: 0,
              }}
            >
              âœ•
            </button>
          </div>
        );
      })}
    </div>
  );
}
