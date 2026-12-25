'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../contexts/AuthContext';
import { io, Socket } from 'socket.io-client';
import { IconOrders, IconRefresh, IconCheck, IconClock, IconX } from '../../../components/Icons';

interface PendingAssignment {
  orderId: string;
  orderNumber: string;
  driverId: string;
  driverName: string;
  status: 'WAITING' | 'ACCEPTED' | 'REJECTED';
  message: string;
  assignedAt: number;
}

interface UnassignedOrder {
  id: string;
  orderNumber: string;
  merchantName: string;
  merchantAddress: string;
  merchantLat: number | null;
  merchantLng: number | null;
  customerName: string;
  customerAddress: string;
  customerLat: number | null;
  customerLng: number | null;
  total: number;
  deliveryFee: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
  waitingMinutes: number;
}

interface AvailableDriver {
  id: string;
  name: string;
  phone: string;
  vehiclePlate: string;
  vehicleType: string;
  rating: number;
  totalDeliveries: number;
  activeOrdersCount: number;
  currentLat: number | null;
  currentLng: number | null;
  distanceKm: number | null;
  score: number;
  lastLocationUpdate: string;
}

function toCoord(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return !isNaN(n) && n !== 0 ? n : null;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function scoreDriver(
  driverLat: number | null,
  driverLng: number | null,
  ratingAvg: number,
  totalRatings: number,
  activeCount: number,
  merchantLat: number | null,
  merchantLng: number | null
): number {
  const distScore =
    driverLat !== null && driverLng !== null && merchantLat !== null && merchantLng !== null
      ? Math.max(0, 30 - haversineKm(driverLat, driverLng, merchantLat, merchantLng) * 4)
      : 0;
  const ratingScore = (ratingAvg / 5.0) * 20;
  const loadScore = Math.max(0, 30 - activeCount * 12);
  const expScore = Math.min(20, totalRatings * 0.2);
  return Math.round(distScore + ratingScore + loadScore + expScore);
}

const STATUS_META: Record<string, { label: string; color: string; bg: string; border: string }> = {
  PENDING: { label: 'An Atant', color: '#B45309', bg: '#FEF3C7', border: '#FDE68A' },
  CONFIRMED: { label: 'Konfime', color: '#047857', bg: '#ECFDF5', border: '#A7F3D0' },
  PREPARING: { label: 'Ap Prepare', color: '#6D28D9', bg: '#EDE9FE', border: '#DDD6FE' },
  READY_FOR_PICKUP: { label: 'PrÃ¨ pou Ranmase', color: '#1D4ED8', bg: '#DBEAFE', border: '#BFDBFE' },
  RESTAURANT_ACCEPTED: { label: 'Aksepte', color: '#0E7490', bg: '#CFFAFE', border: '#A5F3FC' },
};

export default function DispatchPage() {
  const { user } = useAuth();
  const [unassigned, setUnassigned] = useState<UnassignedOrder[]>([]);
  const [availableDrivers, setAvailableDrivers] = useState<AvailableDriver[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<UnassignedOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastRefresh, setLastRefresh] = useState(new Date());
  const [pendingAssignment, setPendingAssignment] = useState<PendingAssignment | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const loadUnassigned = useCallback(async () => {
    const { data, error } = await supabase
      .from('orders')
      .select(`*,
        merchant:merchants(id, name, address, latitude, longitude),
        customer:users!orders_customerId_fkey(id, firstName, lastName, phoneNumber)`)
      .in('status', ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'RESTAURANT_ACCEPTED'])
      .is('driverId', null)
      .order('createdAt', { ascending: true })
      .limit(50);

    if (error) { console.error('ErÃ¨ loadUnassigned:', error); return; }
    const now = new Date();
    setUnassigned((data || []).map((o: any) => ({
      id: o.id,
      orderNumber: o.orderNumber || o.id.slice(0, 8),
      merchantName: o.merchant?.name || 'Marchand',
      merchantAddress: o.merchant?.address || 'Okap',
      merchantLat: toCoord(o.merchantLatitude) ?? toCoord(o.merchant?.latitude),
      merchantLng: toCoord(o.merchantLongitude) ?? toCoord(o.merchant?.longitude),
      customerName: o.customer ? `${o.customer.firstName} ${o.customer.lastName}` : 'Kliyan',
      customerAddress: o.deliveryAddress || 'Adres kliyan',
      customerLat: toCoord(o.deliveryLatitude),
      customerLng: toCoord(o.deliveryLongitude),
      total: Number(o.total || o.totalAmount || 0),
      deliveryFee: Number(o.deliveryFee || 0),
      paymentMethod: o.paymentMethod || 'CASH_ON_DELIVERY',
      status: o.status,
      createdAt: o.createdAt,
      waitingMinutes: Math.floor((now.getTime() - new Date(o.createdAt).getTime()) / 60000),
    })));
  }, []);

  const loadAvailableDrivers = useCallback(async (order: UnassignedOrder | null) => {
    const { data, error } = await supabase
      .from('driver_profiles')
      .select(`id, status, isApproved, currentLatitude, currentLongitude,
        vehicleType, vehiclePlate, rating, totalDeliveries, lastLocationUpdate,
        user:users(firstName, lastName, phoneNumber)`)
      .eq('status', 'ONLINE')
      .eq('isApproved', true);

    if (error) { console.error('ErÃ¨ loadAvailableDrivers:', error); return; }
    const mLat = order?.merchantLat ?? null;
    const mLng = order?.merchantLng ?? null;

    const scored: AvailableDriver[] = await Promise.all(
      (data || []).map(async (d: any) => {
        const { count: activeCount } = await supabase
          .from('orders').select('*', { count: 'exact', head: true })
          .eq('driverId', d.id)
          .in('status', ['DRIVER_ASSIGNED', 'IN_TRANSIT', 'PICKED_UP']);
        const dLat = toCoord(d.currentLatitude);
        const dLng = toCoord(d.currentLongitude);
        const driverRating = Number(d.rating || 5.0);
        const deliveriesCount = Number(d.totalDeliveries || 0);
        const distanceKm =
          dLat !== null && dLng !== null && mLat !== null && mLng !== null
            ? haversineKm(dLat, dLng, mLat, mLng)
            : null;
        return {
          id: d.id,
          name: d.user ? `${d.user.firstName} ${d.user.lastName}` : 'ChofÃ¨',
          phone: d.user?.phoneNumber || '--',
          vehiclePlate: d.vehiclePlate || '--',
          vehicleType: d.vehicleType || 'MOTO',
          rating: driverRating,
          totalDeliveries: deliveriesCount,
          activeOrdersCount: activeCount || 0,
          currentLat: dLat,
          currentLng: dLng,
          distanceKm,
          score: scoreDriver(dLat, dLng, driverRating, deliveriesCount, activeCount || 0, mLat, mLng),
          lastLocationUpdate: d.lastLocationUpdate
            ? new Date(d.lastLocationUpdate).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
            : 'Enkoni',
        };
      })
    );
    const filtered = scored
      .filter(d => d.distanceKm !== null && d.distanceKm <= 7 && d.activeOrdersCount < 3)
      .sort((a, b) => b.score - a.score);
    const fallbackSorted = [...scored].sort((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) return b.score - a.score;
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      return a.distanceKm - b.distanceKm;
    });
    setAvailableDrivers(filtered.length > 0 ? filtered : fallbackSorted);
  }, []);

  async function confirmOrder(orderId: string) {
    setErrorMsg('');
    const { error } = await supabase
      .from('orders')
      .update({ status: 'CONFIRMED', updatedAt: new Date().toISOString() })
      .eq('id', orderId);
    if (error) {
      setErrorMsg(`ErÃ¨ konfimasyon: ${error.message}`);
      return false;
    }
    setSelectedOrder(prev => (prev && prev.id === orderId ? { ...prev, status: 'CONFIRMED' } : prev));
    await loadUnassigned();
    setSuccessMsg('KÃ²mand konfime! Kounye a ou kapab asiyen yon livrÃ¨.');
    return true;
  }

  async function assignDriver(orderId: string, driverId: string, driverName: string) {
    setAssigning(driverId);
    setErrorMsg('');
    const orderNumber = selectedOrder?.orderNumber || orderId.slice(0, 8);

    if (selectedOrder?.status === 'PENDING') {
      await supabase
        .from('orders')
        .update({ status: 'CONFIRMED', updatedAt: new Date().toISOString() })
        .eq('id', orderId);
    }

    setPendingAssignment({
      orderId,
      orderNumber,
      driverId,
      driverName,
      status: 'WAITING',
      message: `KÃ²mand #${orderNumber} voye ba ${driverName}. Ap tann repons sou telefÃ²n li (25s)...`,
      assignedAt: Date.now(),
    });

    try {
      const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';
      const token = typeof window !== 'undefined' ? localStorage.getItem('admin_token') : null;

      const res = await fetch(`${BACKEND_URL}/api/v1/orders/${orderId}/assign-driver`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ driverId }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `ErÃ¨ serveur ${res.status}`);
      }

      if (socketRef.current?.connected) {
        socketRef.current.emit('admin:assign_driver', { orderId, driverId });
      }

      setSuccessMsg(`AlÃ¨t voye ba ${driverName}. Ap tann konfimasyon li.`);
      setSelectedOrder(null);
      await loadUnassigned();
    } catch (err: any) {
      console.warn('Backend unavailable or fallback triggered, updating Supabase and emitting WebSocket:', err.message);
      try {
        const { error } = await supabase.from('orders')
          .update({ driverId, status: 'DRIVER_ASSIGNED', updatedAt: new Date().toISOString() })
          .eq('id', orderId);
        if (error) throw new Error(error.message);

        if (socketRef.current?.connected) {
          socketRef.current.emit('admin:assign_driver', { orderId, driverId });
        }
        setPendingAssignment({
          orderId,
          orderNumber,
          driverId,
          driverName,
          status: 'ACCEPTED',
          message: `${driverName} asiyen sou kÃ²mand #${orderNumber}.`,
          assignedAt: Date.now(),
        });
        setSelectedOrder(null);
        await loadUnassigned();
      } catch (fbErr: any) {
        setPendingAssignment(null);
        setErrorMsg(`ErÃ¨ asiyasyon: ${fbErr.message}`);
      }
    } finally {
      setAssigning(null);
    }
  }

  async function refresh() {
    setLoading(true);
    await Promise.all([loadUnassigned(), loadAvailableDrivers(selectedOrder)]);
    setLastRefresh(new Date());
    setLoading(false);
  }

  useEffect(() => {
    refresh();

    const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';
    const socket: Socket = io(BACKEND_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('admin:join');
      socket.emit('admin:join_dispatch');
    });

    socket.on('admin:mission_accepted', (data: any) => {
      setPendingAssignment(prev => ({
        orderId: data.orderId,
        orderNumber: (prev && prev.orderId === data.orderId) ? prev.orderNumber : (data.orderNumber || data.orderId?.slice(0, 8)),
        driverId: data.driverId,
        driverName: (prev && prev.driverId === data.driverId) ? prev.driverName : 'LivrÃ¨ a',
        status: 'ACCEPTED',
        message: `${(prev && prev.driverName) || 'LivrÃ¨ a'} aksepte kÃ²mand lan.`,
        assignedAt: Date.now(),
      }));
      setSuccessMsg('LivrÃ¨ a aksepte kÃ²mand lan.');
      loadUnassigned();
    });

    socket.on('admin:mission_rejected', (data: any) => {
      setPendingAssignment(prev => ({
        orderId: data.orderId,
        orderNumber: (prev && prev.orderId === data.orderId) ? prev.orderNumber : (data.orderNumber || data.orderId?.slice(0, 8)),
        driverId: data.driverId,
        driverName: (prev && prev.driverId === data.driverId) ? prev.driverName : 'LivrÃ¨ a',
        status: 'REJECTED',
        message: 'LivrÃ¨ a refize oswa delÃ¨ 25s la pase. KÃ²mand lan retounen nan lis la.',
        assignedAt: Date.now(),
      }));
      setErrorMsg('LivrÃ¨ a pa aksepte kÃ²mand lan. Chwazi yon lÃ²t livrÃ¨.');
      loadUnassigned();
    });

    socket.on('admin:order:status_updated', () => {
      loadUnassigned();
    });

    const channel = supabase.channel('dispatch-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload: any) => {
        loadUnassigned();
        if (payload?.new?.status === 'DRIVER_ASSIGNED' || payload?.new?.status === 'DRIVER_ARRIVING') {
          setPendingAssignment(prev => prev && prev.orderId === payload.new.id ? {
            ...prev,
            status: 'ACCEPTED',
            message: `KÃ²mand #${payload.new.orderNumber || prev.orderNumber} konfime.`,
            assignedAt: Date.now(),
          } : null);
        }
      })
      .subscribe();

    const interval = setInterval(refresh, 20000);
    return () => {
      socket.disconnect();
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, []); // eslint-disable-line

  useEffect(() => {
    if (unassigned.length > 0 && !selectedOrder) {
      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const targetId = params?.get('orderId');
      if (targetId) {
        const found = unassigned.find(o => o.id === targetId);
        if (found) {
          setSelectedOrder(found);
          loadAvailableDrivers(found);
        }
      }
    }
  }, [unassigned, selectedOrder, loadAvailableDrivers]);

  useEffect(() => { if (selectedOrder) loadAvailableDrivers(selectedOrder); }, [selectedOrder, loadAvailableDrivers]);

  return (
    <>
      <div className="topbar">
        <div>
          <div className="topbar-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconOrders size={20} color="#0F172A" />
            <span>Centre Dispatch</span>
          </div>
          <div className="topbar-subtitle">
            Cap-HaÃ¯tien &bull; DÃ¨nye mizajou a {lastRefresh.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        </div>

        <div className="topbar-actions">
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: '#ECFDF5',
            border: '1px solid #A7F3D0',
            borderRadius: 8,
            padding: '6px 11px',
          }}>
            <span className="live-dot" style={{ width: 6, height: 6 }} />
            <span style={{ fontSize: 12, color: '#047857', fontWeight: 600 }}>
              An dirÃ¨k
            </span>
          </div>

          <button
            className="btn btn-sm btn-secondary"
            onClick={refresh}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              padding: '7px 14px',
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 8,
              color: '#334155',
            }}
          >
            <IconRefresh size={13} color="#475569" className={loading ? 'spin-icon' : ''} />
            <span>{loading ? 'Ap chaje...' : 'Aktyalize'}</span>
          </button>
        </div>
      </div>

      <div className="page-container">
        {user?.role === 'DISPATCHER' && (
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '14px 18px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                Bonjou, {user.firstName || 'OperatÃ¨ Dispatch'}
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                PÃ²s Dispatch Cap-HaÃ¯tien &bull; Asiyen kÃ²mand ak livrÃ¨ ki disponib yo
              </div>
            </div>
            <span style={{
              background: '#ECFDF5',
              color: '#047857',
              border: '1px solid #A7F3D0',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
            }}>
              PÃ²s Aktif
            </span>
          </div>
        )}

        {/* Summary Strip */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          marginBottom: 20,
        }}>
          <div style={{
            background: '#FFFFFF',
            border: unassigned.length > 0 ? '1px solid #FECACA' : '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>Pou Dispatche</div>
            <div style={{
              fontSize: 26,
              fontWeight: 700,
              color: unassigned.length > 0 ? '#B91C1C' : '#0F172A',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.1,
            }}>
              {unassigned.length}
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
              {unassigned.length === 0 ? 'Okenn kÃ²mand an atant' : 'KÃ²mand san livrÃ¨'}
            </div>
          </div>

          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>LivrÃ¨ Disponib</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {availableDrivers.length}
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
              An liy ak apwouve kounye a
            </div>
          </div>

          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>DÃ¨nye Senkro</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
              {lastRefresh.toLocaleTimeString('fr-FR')}
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
              Mizajou otomatik chak 20s
            </div>
          </div>
        </div>

        {/* Assignment Status Banner */}
        {pendingAssignment && (
          <div style={{
            padding: '14px 18px',
            borderRadius: 10,
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            background: pendingAssignment.status === 'ACCEPTED'
              ? '#ECFDF5'
              : pendingAssignment.status === 'REJECTED'
              ? '#FEF2F2'
              : '#FFFBEB',
            border: `1px solid ${
              pendingAssignment.status === 'ACCEPTED'
                ? '#A7F3D0'
                : pendingAssignment.status === 'REJECTED'
                ? '#FECACA'
                : '#FDE68A'
            }`,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: pendingAssignment.status === 'ACCEPTED'
                  ? '#10B981'
                  : pendingAssignment.status === 'REJECTED'
                  ? '#EF4444'
                  : '#F59E0B',
                color: '#FFFFFF',
                flexShrink: 0,
              }}>
                {pendingAssignment.status === 'ACCEPTED' ? <IconCheck size={16} color="#FFFFFF" /> :
                  pendingAssignment.status === 'REJECTED' ? <IconX size={16} color="#FFFFFF" /> :
                  <IconClock size={16} color="#FFFFFF" />}
              </div>
              <div>
                <div style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: pendingAssignment.status === 'ACCEPTED'
                    ? '#065F46'
                    : pendingAssignment.status === 'REJECTED'
                    ? '#991B1B'
                    : '#92400E',
                }}>
                  {pendingAssignment.status === 'ACCEPTED' && 'LivrÃ¨ asiyen ak siksÃ¨'}
                  {pendingAssignment.status === 'REJECTED' && 'LivrÃ¨ pa aksepte kous la'}
                  {pendingAssignment.status === 'WAITING' && 'Ap tann repons livrÃ¨ a (25s)...'}
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                  {pendingAssignment.message}
                </div>
              </div>
            </div>
            <button
              onClick={() => setPendingAssignment(null)}
              style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                color: '#64748B',
                cursor: 'pointer',
                width: 28,
                height: 28,
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <IconX size={14} />
            </button>
          </div>
        )}

        {successMsg && !pendingAssignment && (
          <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 10, padding: '11px 16px', marginBottom: 18, color: '#065F46', fontSize: 13, fontWeight: 600 }}>
            {successMsg}
          </div>
        )}
        {errorMsg && !pendingAssignment && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: '11px 16px', marginBottom: 18, color: '#991B1B', fontSize: 13, fontWeight: 600 }}>
            {errorMsg}
          </div>
        )}

        {/* Main Split Workspace */}
        <div
          className="dispatch-main-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: selectedOrder ? '1fr 400px' : '1fr',
            gap: 20,
            alignItems: 'start',
          }}
        >
          {/* Unassigned Orders Queue */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            overflow: 'hidden',
          }}>
            <div style={{
              padding: '14px 18px',
              borderBottom: '1px solid #E2E8F0',
              background: '#F8FAFC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3 style={{ margin: 0, fontWeight: 700, fontSize: 14, color: '#0F172A' }}>
                  KÃ²mand an Atant
                </h3>
                {unassigned.length > 0 && (
                  <span style={{
                    background: '#0F172A',
                    color: '#FFFFFF',
                    borderRadius: 10,
                    padding: '1px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {unassigned.length}
                  </span>
                )}
              </div>
              <span style={{ fontSize: 12, color: '#64748B' }}>Pi ansyen an premye</span>
            </div>

            {loading ? (
              <div style={{ padding: 48, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                Ap chaje kÃ²mand yo...
              </div>
            ) : unassigned.length === 0 ? (
              <div style={{ padding: '56px 24px', textAlign: 'center' }}>
                <div style={{
                  width: 44,
                  height: 44,
                  borderRadius: 10,
                  background: '#ECFDF5',
                  border: '1px solid #A7F3D0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 14px',
                }}>
                  <IconCheck size={20} color="#059669" />
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>
                  Tout kÃ²mand yo gen livrÃ¨
                </div>
                <div style={{ fontSize: 13, color: '#64748B', maxWidth: 380, margin: '0 auto' }}>
                  Okenn kÃ²mand pa an atant kounye a. Nouvo kÃ²mand yo ap parÃ¨t otomatikman isit la.
                </div>
              </div>
            ) : (
              <div style={{ padding: 14, background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {unassigned.map((order, idx) => {
              const isSelected = selectedOrder?.id === order.id;
              const isUrgent = order.waitingMinutes >= 10;
              const delivDist =
                order.merchantLat !== null &&
                order.merchantLng !== null &&
                order.customerLat !== null &&
                order.customerLng !== null
                  ? haversineKm(order.merchantLat, order.merchantLng, order.customerLat, order.customerLng)
                  : null;
              const meta = STATUS_META[order.status] || { label: order.status.replace(/_/g, ' '), color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' };

              return (
                <div
                  key={order.id}
                  onClick={() => setSelectedOrder(isSelected ? null : order)}
                  style={{
                    padding: '16px 18px',
                    borderRadius: 12,
                    border: isSelected ? '1.5px solid #0F172A' : '1px solid #E2E8F0',
                    borderLeft: isSelected
                      ? '4px solid #0F172A'
                      : isUrgent
                      ? '4px solid #DC2626'
                      : '4px solid #4F46E5',
                    cursor: 'pointer',
                    background: isSelected ? '#FFFBF7' : '#FFFFFF',
                    boxShadow: isSelected
                      ? '0 6px 18px rgba(15, 23, 42, 0.08)'
                      : '0 1px 3px rgba(15, 23, 42, 0.04)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {/* Header: Order # + Status */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        paddingBottom: 10,
                        marginBottom: 12,
                        borderBottom: '1px dashed #E2E8F0',
                        flexWrap: 'wrap',
                      }}>
                        <span style={{
                          fontSize: 11,
                          fontWeight: 800,
                          color: '#64748B',
                          background: '#F1F5F9',
                          padding: '2px 7px',
                          borderRadius: 6,
                        }}>
                          #{idx + 1}
                        </span>
                        <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#0F172A', fontSize: 14 }}>
                          #{order.orderNumber}
                        </span>
                        <span style={{
                          background: meta.bg,
                          color: meta.color,
                          border: `1px solid ${meta.border}`,
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                        }}>
                          {meta.label}
                        </span>
                        {isUrgent && (
                          <span style={{
                            background: '#FEF2F2',
                            color: '#B91C1C',
                            border: '1px solid #FECACA',
                            padding: '2px 8px',
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 700,
                          }}>
                            Ijan ({order.waitingMinutes} min)
                          </span>
                        )}
                      </div>

                      {/* Route: Pickup -> Dropoff */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, fontSize: 12 }}>
                        <div style={{ paddingRight: 12, borderRight: '1px solid #F1F5F9' }}>
                          <div style={{ color: '#64748B', fontSize: 11, fontWeight: 700, marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            Ramase (Machann)
                          </div>
                          <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 2 }}>{order.merchantName}</div>
                          <div style={{ color: '#64748B', lineHeight: 1.35 }}>{order.merchantAddress}</div>
                        </div>
                        <div>
                          <div style={{ color: '#64748B', fontSize: 11, fontWeight: 700, marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            Livre (Kliyan)
                          </div>
                          <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 2 }}>{order.customerName}</div>
                          <div style={{ color: '#64748B', lineHeight: 1.35 }}>{order.customerAddress}</div>
                        </div>
                      </div>

                      {/* Footer metadata */}
                      <div style={{
                        marginTop: 12,
                        paddingTop: 10,
                        borderTop: '1px solid #F1F5F9',
                        fontSize: 12,
                        color: '#64748B',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 12,
                      }}>
                        <span>
                          Distans: <strong style={{ color: delivDist !== null ? '#0F172A' : '#B45309' }}>{delivDist !== null ? `${delivDist} km` : 'GPS manke'}</strong>
                        </span>
                        <span style={{ color: '#CBD5E1' }}>|</span>
                        <span>
                          Peman: <strong style={{ color: '#0F172A' }}>{order.paymentMethod === 'CASH_ON_DELIVERY' ? 'Kach' : order.paymentMethod}</strong>
                        </span>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0, paddingLeft: 12, borderLeft: '1px solid #F1F5F9' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                        {order.deliveryFee.toLocaleString()} HTG
                      </div>
                      <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                        Atant: {order.waitingMinutes} min
                      </div>
                      <div style={{
                        marginTop: 12,
                        display: 'inline-block',
                        padding: '6px 12px',
                        borderRadius: 8,
                        border: isSelected ? '1px solid #0F172A' : '1px solid #CBD5E1',
                        background: isSelected ? '#0F172A' : '#FFFFFF',
                        color: isSelected ? '#FFFFFF' : '#334155',
                        fontWeight: 700,
                        fontSize: 12,
                      }}>
                        {isSelected ? 'Chwazi âœ“' : 'Chwazi LivrÃ¨'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
              </div>
            )}
          </div>

          {/* Right Panel: Available Drivers */}
          {selectedOrder && (
            <div style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              overflow: 'hidden',
              position: 'sticky',
              top: 80,
            }}>
              <div style={{
                padding: '14px 18px',
                borderBottom: '1px solid #E2E8F0',
                background: '#F8FAFC',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#0F172A' }}>
                    KÃ²mand #{selectedOrder.orderNumber}
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                    {selectedOrder.merchantName} &rarr; {selectedOrder.customerName}
                  </div>
                </div>
                <button
                  onClick={() => setSelectedOrder(null)}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: 7,
                    width: 28,
                    height: 28,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#64748B',
                  }}
                >
                  <IconX size={14} />
                </button>
              </div>

              <div style={{ padding: '10px 18px', borderBottom: '1px solid #F1F5F9', fontSize: 12, color: '#475569', fontWeight: 600 }}>
                {availableDrivers.length} livrÃ¨ disponib &bull; Klase pa pwoksimite
              </div>

              {selectedOrder.status === 'PENDING' && (
                <div style={{
                  padding: '10px 18px',
                  background: '#FFFBEB',
                  borderBottom: '1px solid #FDE68A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}>
                  <span style={{ fontSize: 12, color: '#92400E', fontWeight: 600 }}>
                    KÃ²mand sa a poko konfime (PENDING).
                  </span>
                  <button
                    onClick={() => confirmOrder(selectedOrder.id)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: 'none',
                      background: '#D97706',
                      color: '#FFFFFF',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    Konfime KÃ²mand lan
                  </button>
                </div>
              )}

              <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
                {availableDrivers.length === 0 ? (
                  <div style={{ padding: '36px 18px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                    Okenn livrÃ¨ pa an liy kounye a. LivrÃ¨ yo dwe aktive estati &laquo; An liy &raquo; ak GPS yo.
                  </div>
                ) : availableDrivers.map((driver, idx) => (
                  <div
                    key={driver.id}
                    style={{
                      padding: '14px 18px',
                      borderBottom: '1px solid #F1F5F9',
                      background: idx === 0 ? '#F8FAFC' : '#FFFFFF',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                        <span style={{ fontWeight: 600, fontSize: 13, color: '#0F172A' }}>
                          {driver.name}
                        </span>
                        {idx === 0 && (
                          <span style={{
                            background: '#ECFDF5',
                            color: '#047857',
                            border: '1px solid #A7F3D0',
                            padding: '1px 6px',
                            borderRadius: 5,
                            fontSize: 10,
                            fontWeight: 600,
                          }}>
                            Pi pre
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>
                        {driver.vehiclePlate} &bull; {driver.phone}
                      </div>

                      <div style={{ fontSize: 12, display: 'flex', gap: 10, flexWrap: 'wrap', color: '#475569' }}>
                        <span><strong>{driver.distanceKm !== null ? `${driver.distanceKm} km` : 'GPS manke'}</strong></span>
                        <span>&bull;</span>
                        <span>NÃ²t {driver.rating.toFixed(1)}</span>
                        <span>&bull;</span>
                        <span>{driver.activeOrdersCount} kous aktif</span>
                      </div>

                      <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 3 }}>
                        GPS: {driver.lastLocationUpdate}
                      </div>
                    </div>

                    <button
                      disabled={assigning === driver.id}
                      onClick={() => assignDriver(selectedOrder.id, driver.id, driver.name)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: 7,
                        border: '1px solid #0F172A',
                        background: '#0F172A',
                        color: '#FFFFFF',
                        fontWeight: 600,
                        fontSize: 12,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {assigning === driver.id
                        ? 'Ap voye...'
                        : selectedOrder.status === 'PENDING'
                        ? 'Konfime & Asiyen'
                        : 'Asiyen'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
