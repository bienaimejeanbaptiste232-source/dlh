'use client';
import { useEffect, useState, useMemo } from 'react';
import {
  getPackages,
  getDrivers,
  assignPackageDriver,
  updatePackageStatus,
  supabase,
} from '../../../lib/supabase';
import {
  IconOrders,
  IconRefresh,
  IconSearch,
  IconPhone,
  IconX,
} from '../../../components/Icons';

const STATUS_META: Record<string, { label: string; desc: string; step: number; color: string; bg: string; border: string }> = {
  PENDING: {
    label: 'Ap Tann Livrè',
    desc: 'Demann lan anrejistre. Li poko gen yon livrè ki asiyen pou pase pran pake a.',
    step: 1,
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#FDE68A',
  },
  ASSIGNED: {
    label: 'Livrè Asiyen',
    desc: 'Yon livrè deja asiyen epi li sou wout pou l al ranmase pake a.',
    step: 2,
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: '#BFDBFE',
  },
  DRIVER_ASSIGNED: {
    label: 'Livrè Asiyen',
    desc: 'Yon livrè deja asiyen epi li sou wout pou l al ranmase pake a.',
    step: 2,
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: '#BFDBFE',
  },
  PICKED_UP: {
    label: 'Pake Ranmase',
    desc: 'Livrè a deja pran pake a nan men ekspeditè a.',
    step: 3,
    color: '#C2410C',
    bg: '#FFEDD5',
    border: '#FED7AA',
  },
  IN_TRANSIT: {
    label: 'An Wout',
    desc: 'Pake a nan wout pou l rive nan men destinatè a.',
    step: 3,
    color: '#6D28D9',
    bg: '#EDE9FE',
    border: '#DDD6FE',
  },
  DELIVERED: {
    label: 'Livre',
    desc: 'Pake a remèt bay destinatè a avèk siksè.',
    step: 4,
    color: '#047857',
    bg: '#D1FAE5',
    border: '#A7F3D0',
  },
  CANCELLED: {
    label: 'Anile',
    desc: 'Livrezon pake sa a anile.',
    step: 0,
    color: '#B91C1C',
    bg: '#FEE2E2',
    border: '#FECACA',
  },
};

const SIZE_LABELS: Record<string, string> = {
  SMALL: 'Ti Pake (Anvlòp / Dokiman)',
  MEDIUM: 'Mwayen (Sak / Bwat)',
  LARGE: 'Gwo Pake (Katon / Plizyè atik)',
};

function buildPackageShareMessage(pkg: any): string {
  const code = pkg.order_number || pkg.id;
  const webBase = process.env.NEXT_PUBLIC_WEB_URL || 'https://dlh.ht';
  const trackUrl = `${webBase}/track/${encodeURIComponent(code)}`;
  const recipient = pkg.recipient_name ? ` pou ${pkg.recipient_name}` : '';
  return `Bonjou! Men nimewo kòmand Delivery Lakay ou a${recipient}: #${code}.\nOu ka swiv tout etap livrezon an dirèkteman (san bezwen kont) sou: ${trackUrl}`;
}

const FILTER_TABS = [
  { key: 'ALL', label: 'Tout' },
  { key: 'PENDING', label: 'Ap tann' },
  { key: 'DRIVER_ASSIGNED', label: 'Asiyen' },
  { key: 'PICKED_UP', label: 'Ranmase' },
  { key: 'DELIVERED', label: 'Livre' },
  { key: 'CANCELLED', label: 'Anile' },
];

export default function PackagesPage() {
  const [packages, setPackages] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [assignModalPkg, setAssignModalPkg] = useState<any | null>(null);
  const [detailPkg, setDetailPkg] = useState<any | null>(null);
  const [shareText, setShareText] = useState('');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [driverSearch, setDriverSearch] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

  function openDetail(pkg: any) {
    setDetailPkg(pkg);
    setShareText(buildPackageShareMessage(pkg));
    setCopiedFlag(false);
  }

  function handleCopyShare(text: string) {
    try {
      navigator.clipboard.writeText(text);
      setCopiedFlag(true);
      setTimeout(() => setCopiedFlag(false), 2500);
    } catch {
      alert('Pa kapab kopye otomatikman.');
    }
  }

  async function loadAll() {
    try {
      const [pkgs, drvs] = await Promise.all([getPackages(100), getDrivers()]);
      setPackages(pkgs);
      setDrivers(drvs);
      setLastRefreshed(new Date());
    } catch (err) {
      console.error('Erreur chargement colis:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    const channel = supabase
      .channel('packages-admin-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'package_deliveries' }, () => {
        loadAll();
      })
      .subscribe();
    const timer = setInterval(loadAll, 15000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(timer);
    };
  }, []);

  const metrics = useMemo(() => {
    const pending = packages.filter(p => (p.status || 'PENDING') === 'PENDING').length;
    const inProgress = packages.filter(p =>
      ['ASSIGNED', 'DRIVER_ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(p.status)
    ).length;
    const delivered = packages.filter(p => p.status === 'DELIVERED').length;
    const revenue = packages
      .filter(p => p.status !== 'CANCELLED')
      .reduce((s, p) => s + Number(p.delivery_fee || 0) + Number(p.service_fee ?? 50), 0);
    return { total: packages.length, pending, inProgress, delivered, revenue };
  }, [packages]);

  const countsByTab = useMemo(() => {
    const map: Record<string, number> = {
      ALL: packages.length,
      PENDING: 0,
      DRIVER_ASSIGNED: 0,
      PICKED_UP: 0,
      DELIVERED: 0,
      CANCELLED: 0,
    };
    for (const p of packages) {
      const st = (p.status || 'PENDING').toUpperCase();
      if (st === 'PENDING') map.PENDING++;
      else if (st === 'ASSIGNED' || st === 'DRIVER_ASSIGNED') map.DRIVER_ASSIGNED++;
      else if (st === 'PICKED_UP' || st === 'IN_TRANSIT') map.PICKED_UP++;
      else if (st === 'DELIVERED') map.DELIVERED++;
      else if (st === 'CANCELLED') map.CANCELLED++;
    }
    return map;
  }, [packages]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter(p => {
      const st = (p.status || 'PENDING').toUpperCase();
      const matchStatus =
        filterStatus === 'ALL' ||
        st === filterStatus ||
        (filterStatus === 'DRIVER_ASSIGNED' && st === 'ASSIGNED') ||
        (filterStatus === 'PICKED_UP' && st === 'IN_TRANSIT');
      if (!matchStatus) return false;
      if (!q) return true;
      return (
        (p.order_number || '').toLowerCase().includes(q) ||
        (p.customer_name || '').toLowerCase().includes(q) ||
        (p.pickup_contact_name || '').toLowerCase().includes(q) ||
        (p.pickup_address || '').toLowerCase().includes(q) ||
        (p.dropoff_address || '').toLowerCase().includes(q) ||
        (p.recipient_name || '').toLowerCase().includes(q) ||
        (p.recipient_phone || '').toLowerCase().includes(q) ||
        (p.courier_name || '').toLowerCase().includes(q)
      );
    });
  }, [packages, filterStatus, search]);

  const sortedDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    return drivers
      .filter(d => d.isApproved)
      .filter(d => {
        if (!q) return true;
        return (
          (d.name || '').toLowerCase().includes(q) ||
          (d.phone || '').toLowerCase().includes(q) ||
          (d.vehiclePlate || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.status === 'ONLINE' && b.status !== 'ONLINE') return -1;
        if (a.status !== 'ONLINE' && b.status === 'ONLINE') return 1;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [drivers, driverSearch]);

  async function handleAssignDriver(driver: any) {
    if (!assignModalPkg) return;
    setActionLoading(true);
    try {
      await assignPackageDriver(
        assignModalPkg.id,
        driver.driverId || driver.userId,
        driver.name,
        driver.phone
      );
      setAssignModalPkg(null);
      setDriverSearch('');
      await loadAll();
    } catch (err: any) {
      alert('Erreur assignation: ' + (err?.message || err));
    } finally {
      setActionLoading(false);
    }
  }

  async function handleStatus(pkgId: string, nextStatus: string) {
    setActionLoading(true);
    try {
      await updatePackageStatus(pkgId, nextStatus);
      await loadAll();
    } catch (err: any) {
      alert('Erreur statut: ' + (err?.message || err));
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <>
      <div className="topbar">
        <div>
          <div className="topbar-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconOrders size={20} color="#0F172A" />
            <span>Colis & Coursiers</span>
          </div>
          <div className="topbar-subtitle">
            {packages.length} koli &bull; Dènye mizajou a{' '}
            {lastRefreshed.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        </div>
        <div className="topbar-actions">
          <button
            className="btn btn-sm btn-secondary"
            onClick={loadAll}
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
            <IconRefresh size={13} color="#475569" />
            <span>Aktyalize</span>
          </button>
        </div>
      </div>

      <div className="page-container">
        {/* Summary Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 12,
            marginBottom: 20,
          }}
        >
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>Total Koli</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {metrics.total}
            </div>
          </div>

          <div style={{
            background: '#FFFFFF',
            border: metrics.pending > 0 ? '1px solid #FDE68A' : '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>Ap Tann Livrè</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: metrics.pending > 0 ? '#B45309' : '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {metrics.pending}
            </div>
          </div>

          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>An Kou / Livre</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {metrics.inProgress} <span style={{ fontSize: 14, fontWeight: 500, color: '#64748B' }}>/ {metrics.delivered}</span>
            </div>
          </div>

          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '16px 18px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>Total Frè</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#0F172A', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
              {metrics.revenue.toLocaleString()} <span style={{ fontSize: 13, fontWeight: 600, color: '#64748B' }}>HTG</span>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {FILTER_TABS.map(t => {
              const active = filterStatus === t.key;
              const count = countsByTab[t.key] ?? 0;
              return (
                <button
                  key={t.key}
                  onClick={() => setFilterStatus(t.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 12px',
                    borderRadius: 8,
                    border: active ? '1px solid #0F172A' : '1px solid #E2E8F0',
                    background: active ? '#0F172A' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#475569',
                    fontWeight: 600,
                    fontSize: 12,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span>{t.label}</span>
                  <span style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 10,
                    background: active ? 'rgba(255,255,255,0.18)' : '#F1F5F9',
                    color: active ? '#FFFFFF' : '#64748B',
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 8,
            padding: '0 12px',
            minWidth: 260,
          }}>
            <IconSearch size={14} color="#94A3B8" />
            <input
              type="text"
              placeholder="Chèche #DLH-PKG, non, adrès, tel..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: '#0F172A',
                fontSize: 13,
                padding: '8px 0',
                width: '100%',
              }}
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', display: 'flex' }}
              >
                <IconX size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div
          style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            overflow: 'hidden',
          }}
        >
          {loading ? (
            <div style={{ padding: 48, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
              Ap chaje koli yo...
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
              Okenn koli pa jwenn pou filt sa a.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Koli</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Trajè (Ramase &rarr; Livre)</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Kontni</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Livrè</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Frè</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Estati</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Aksyon</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(pkg => {
                    const st = (pkg.status || 'PENDING').toUpperCase();
                    const meta = STATUS_META[st] || { label: st, color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' };
                    const total = Number(pkg.delivery_fee || 0) + Number(pkg.service_fee ?? 50);
                    return (
                      <tr
                        key={pkg.id}
                        onClick={() => openDetail(pkg)}
                        style={{ borderBottom: '1px solid #F1F5F9', verticalAlign: 'top', cursor: 'pointer' }}
                      >
                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: '#0F172A' }}>
                            {pkg.order_number}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>
                            {pkg.created_at
                              ? new Date(pkg.created_at).toLocaleString('fr-FR', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : ''}
                          </div>
                        </td>

                        <td style={{ padding: '14px 16px', minWidth: 260, maxWidth: 340 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#EA580C', marginTop: 5, flexShrink: 0 }} />
                              <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                                <span style={{ fontWeight: 600, color: '#0F172A' }}>
                                  {pkg.pickup_contact_name || pkg.customer_name || 'Kliyan'}
                                </span>
                                {(pkg.pickup_contact_phone || pkg.customer_phone) && (
                                  <span style={{ color: '#64748B' }}> &bull; {pkg.pickup_contact_phone || pkg.customer_phone}</span>
                                )}
                                <div style={{ color: '#475569' }}>{pkg.pickup_address}</div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#059669', marginTop: 5, flexShrink: 0 }} />
                              <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                                <span style={{ fontWeight: 600, color: '#0F172A' }}>
                                  {pkg.recipient_name || 'Destinatè'}
                                </span>
                                {pkg.recipient_phone && (
                                  <span style={{ color: '#64748B' }}> &bull; {pkg.recipient_phone}</span>
                                )}
                                <div style={{ color: '#475569' }}>{pkg.dropoff_address}</div>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td style={{ padding: '14px 16px', fontSize: 12, maxWidth: 200 }}>
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>
                            {pkg.package_description || pkg.package_size || 'Koli'}
                          </div>
                          <div style={{ color: '#64748B', marginTop: 2 }}>
                            {pkg.package_size}{pkg.estimated_weight ? ` • ${pkg.estimated_weight}` : ''}
                          </div>
                          {pkg.notes && (
                            <div style={{ color: '#B45309', marginTop: 4, fontSize: 11 }}>
                              Nòt: {pkg.notes}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: '14px 16px', fontSize: 12, whiteSpace: 'nowrap' }}>
                          {pkg.courier_name ? (
                            <div>
                              <div style={{ fontWeight: 600, color: '#0F172A' }}>{pkg.courier_name}</div>
                              <div style={{ color: '#64748B', marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <IconPhone size={11} color="#94A3B8" />
                                <span>{pkg.courier_phone}</span>
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>Poko asiyen</span>
                          )}
                        </td>

                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                            {total.toLocaleString()} HTG
                          </div>
                          <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                            {pkg.payment_method === 'CASH_ON_DELIVERY' ? 'Kach' : pkg.payment_method || 'Kach'}
                          </div>
                        </td>

                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              background: meta.bg,
                              color: meta.color,
                              border: `1px solid ${meta.border}`,
                              padding: '3px 9px',
                              borderRadius: 6,
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          >
                            {meta.label}
                          </span>
                        </td>

                        <td
                          onClick={e => e.stopPropagation()}
                          style={{ padding: '14px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}
                        >
                          <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button
                              onClick={() => openDetail(pkg)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: 7,
                                border: '1px solid #E2E8F0',
                                cursor: 'pointer',
                                background: '#FFFFFF',
                                color: '#334155',
                                fontSize: 12,
                                fontWeight: 600,
                              }}
                            >
                              Detay
                            </button>
                            {st !== 'DELIVERED' && st !== 'CANCELLED' && (
                              <button
                                disabled={actionLoading}
                                onClick={() => {
                                  setDriverSearch('');
                                  setAssignModalPkg(pkg);
                                }}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: 7,
                                  border: pkg.courier_name ? '1px solid #CBD5E1' : '1px solid #0F172A',
                                  cursor: 'pointer',
                                  background: pkg.courier_name ? '#FFFFFF' : '#0F172A',
                                  color: pkg.courier_name ? '#334155' : '#FFFFFF',
                                  fontSize: 12,
                                  fontWeight: 600,
                                }}
                              >
                                {pkg.courier_name ? 'Chanje Livrè' : 'Asiyen Livrè'}
                              </button>
                            )}
                            {(st === 'ASSIGNED' || st === 'DRIVER_ASSIGNED') && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'PICKED_UP')}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: 7,
                                  border: '1px solid #EA580C',
                                  cursor: 'pointer',
                                  background: '#EA580C',
                                  color: '#FFFFFF',
                                  fontSize: 12,
                                  fontWeight: 600,
                                }}
                              >
                                Ranmase
                              </button>
                            )}
                            {(st === 'PICKED_UP' || st === 'IN_TRANSIT') && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'DELIVERED')}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: 7,
                                  border: '1px solid #059669',
                                  cursor: 'pointer',
                                  background: '#059669',
                                  color: '#FFFFFF',
                                  fontSize: 12,
                                  fontWeight: 600,
                                }}
                              >
                                Livre
                              </button>
                            )}
                            {st === 'PENDING' && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'CANCELLED')}
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: 7,
                                  border: '1px solid #E2E8F0',
                                  cursor: 'pointer',
                                  background: '#FFFFFF',
                                  color: '#B91C1C',
                                  fontSize: 12,
                                  fontWeight: 600,
                                }}
                              >
                                Anile
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Assign Driver Modal */}
      {assignModalPkg && (
        <div
          onClick={() => setAssignModalPkg(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: 16,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              width: '100%',
              maxWidth: 480,
              maxHeight: '82vh',
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.16)',
              overflow: 'hidden',
            }}
          >
            <div style={{
              padding: '18px 20px',
              borderBottom: '1px solid #E2E8F0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0F172A' }}>
                  Chwazi yon Livrè
                </h3>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2, fontFamily: 'monospace' }}>
                  {assignModalPkg.order_number}
                </div>
              </div>
              <button
                onClick={() => setAssignModalPkg(null)}
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 8,
                  width: 32,
                  height: 32,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#475569',
                }}
              >
                <IconX size={16} />
              </button>
            </div>

            <div style={{ padding: '12px 20px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', fontSize: 12 }}>
              <div style={{ color: '#475569', marginBottom: 4 }}>
                <strong style={{ color: '#0F172A' }}>Ramase:</strong> {assignModalPkg.pickup_address}
              </div>
              <div style={{ color: '#475569' }}>
                <strong style={{ color: '#0F172A' }}>Livre:</strong> {assignModalPkg.dropoff_address}
              </div>
            </div>

            <div style={{ padding: '12px 20px 8px' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                border: '1px solid #E2E8F0',
                borderRadius: 8,
                padding: '0 10px',
                background: '#FFFFFF',
              }}>
                <IconSearch size={14} color="#94A3B8" />
                <input
                  type="text"
                  placeholder="Chèche livrè pa non, telefòn oswa plak..."
                  value={driverSearch}
                  onChange={e => setDriverSearch(e.target.value)}
                  style={{
                    border: 'none',
                    outline: 'none',
                    width: '100%',
                    padding: '8px 0',
                    fontSize: 13,
                    color: '#0F172A',
                  }}
                />
              </div>
            </div>

            <div style={{ padding: '8px 20px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sortedDrivers.map(d => {
                const isOnline = d.status === 'ONLINE';
                return (
                  <button
                    key={d.driverId}
                    disabled={actionLoading}
                    onClick={() => handleAssignDriver(d)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '11px 14px',
                      borderRadius: 10,
                      border: '1px solid #E2E8F0',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{d.name}</div>
                      <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                        {d.phone} &bull; {d.vehicleType} ({d.vehiclePlate || '—'})
                      </div>
                    </div>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '3px 9px',
                        borderRadius: 6,
                        background: isOnline ? '#D1FAE5' : '#F1F5F9',
                        color: isOnline ? '#047857' : '#64748B',
                      }}
                    >
                      <span style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: isOnline ? '#10B981' : '#94A3B8',
                      }} />
                      {isOnline ? 'An liy' : 'Hò liy'}
                    </span>
                  </button>
                );
              })}
              {sortedDrivers.length === 0 && (
                <div style={{ textAlign: 'center', padding: 24, color: '#64748B', fontSize: 13 }}>
                  Okenn livrè apwouve pa disponib.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Package Details & Share Modal */}
      {detailPkg && (() => {
        const st = (detailPkg.status || 'PENDING').toUpperCase();
        const meta = STATUS_META[st] || {
          label: st,
          desc: 'Estati aktyèl kòmand lan.',
          step: 1,
          color: '#475569',
          bg: '#F1F5F9',
          border: '#E2E8F0',
        };
        const deliveryFee = Number(detailPkg.delivery_fee || 0);
        const serviceFee = Number(detailPkg.service_fee ?? 50);
        const total = deliveryFee + serviceFee;
        const sizeLabel = SIZE_LABELS[(detailPkg.package_size || '').toUpperCase()] || detailPkg.package_size || 'Estanda';
        const steps = [
          { n: 1, label: 'Ap Tann' },
          { n: 2, label: 'Asiyen' },
          { n: 3, label: 'An Wout' },
          { n: 4, label: 'Livre' },
        ];

        return (
          <div
            onClick={() => setDetailPkg(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9998,
              padding: 16,
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                width: '100%',
                maxWidth: 620,
                maxHeight: '88vh',
                display: 'flex',
                flexDirection: 'column',
                border: '1px solid #E2E8F0',
                boxShadow: '0 20px 44px rgba(15, 23, 42, 0.18)',
                overflow: 'hidden',
              }}
            >
              {/* Header */}
              <div style={{
                padding: '18px 22px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 12,
              }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, fontFamily: 'monospace', color: '#0F172A' }}>
                      #{detailPkg.order_number}
                    </h3>
                    <span style={{
                      background: meta.bg,
                      color: meta.color,
                      border: `1px solid ${meta.border}`,
                      padding: '3px 10px',
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 600,
                    }}>
                      {meta.label}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
                    Kreye: {detailPkg.created_at ? new Date(detailPkg.created_at).toLocaleString('fr-FR') : '—'}
                  </div>
                </div>
                <button
                  onClick={() => setDetailPkg(null)}
                  style={{
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: 8,
                    width: 32,
                    height: 32,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#475569',
                  }}
                >
                  <IconX size={16} />
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Status Explanation & Progress */}
                <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A', marginBottom: 4 }}>
                    Esplikasyon Estati a
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
                    {meta.desc}
                  </div>
                  {st !== 'CANCELLED' && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 14 }}>
                      {steps.map(s => {
                        const done = meta.step >= s.n;
                        return (
                          <div key={s.n}>
                            <div style={{
                              height: 4,
                              borderRadius: 4,
                              background: done ? '#0F172A' : '#E2E8F0',
                              marginBottom: 5,
                            }} />
                            <div style={{
                              fontSize: 11,
                              fontWeight: done ? 600 : 500,
                              color: done ? '#0F172A' : '#94A3B8',
                            }}>
                              {s.label}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Pickup & Dropoff */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#EA580C' }} />
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                        Kote pou Ranmase (Ekspeditè)
                      </span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                      {detailPkg.pickup_contact_name || detailPkg.customer_name || 'Kliyan'}
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                      Tel: {detailPkg.pickup_contact_phone || detailPkg.customer_phone || '—'}
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginTop: 6, lineHeight: 1.45 }}>
                      {detailPkg.pickup_address || '—'}
                    </div>
                  </div>

                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#059669' }} />
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                        Kote pou Livre (Destinatè)
                      </span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                      {detailPkg.recipient_name || 'Destinatè'}
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                      Tel: {detailPkg.recipient_phone || '—'}
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginTop: 6, lineHeight: 1.45 }}>
                      {detailPkg.dropoff_address || '—'}
                    </div>
                  </div>
                </div>

                {/* Package Info + Fee Breakdown */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 8 }}>
                      Detay Kontni Pake a
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A' }}>
                      {detailPkg.package_description || 'Pa gen deskripsyon'}
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                      Gwosè: <strong>{sizeLabel}</strong>
                    </div>
                    {detailPkg.estimated_weight && (
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                        Pwa estime: <strong>{detailPkg.estimated_weight}</strong>
                      </div>
                    )}
                    {detailPkg.notes && (
                      <div style={{
                        marginTop: 8,
                        padding: '8px 10px',
                        borderRadius: 7,
                        background: '#FFFBEB',
                        border: '1px solid #FDE68A',
                        fontSize: 12,
                        color: '#92400E',
                      }}>
                        <strong>Nòt kliyan:</strong> {detailPkg.notes}
                      </div>
                    )}
                  </div>

                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 8 }}>
                      Livrè & Frè Livrezon
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginBottom: 8 }}>
                      Livrè:{' '}
                      {detailPkg.courier_name ? (
                        <strong>{detailPkg.courier_name} ({detailPkg.courier_phone})</strong>
                      ) : (
                        <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>Poko asiyen</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569', marginBottom: 3 }}>
                      <span>Frè livrezon</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{deliveryFee.toLocaleString()} HTG</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569', marginBottom: 6 }}>
                      <span>Frè sèvis</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{serviceFee.toLocaleString()} HTG</span>
                    </div>
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 14,
                      fontWeight: 700,
                      color: '#0F172A',
                      borderTop: '1px solid #E2E8F0',
                      paddingTop: 6,
                    }}>
                      <span>Total ({detailPkg.payment_method === 'CASH_ON_DELIVERY' ? 'Kach' : detailPkg.payment_method || 'Kach'})</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{total.toLocaleString()} HTG</span>
                    </div>
                  </div>
                </div>

                {/* Share Order Number & Message */}
                <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px', background: '#F8FAFC' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>
                    Pataje Nimewo Kòmand lan ak yon Ti Mesaj
                  </div>
                  <div style={{ fontSize: 11, color: '#64748B', marginBottom: 8 }}>
                    Ou ka modifye mesaj la si w vle, epi kopye l oswa voye l dirèk sou WhatsApp bay kliyan an oswa destinatè a.
                  </div>
                  <textarea
                    rows={3}
                    value={shareText}
                    onChange={e => setShareText(e.target.value)}
                    style={{
                      width: '100%',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1',
                      padding: '9px 11px',
                      fontSize: 12,
                      color: '#0F172A',
                      background: '#FFFFFF',
                      fontFamily: 'inherit',
                      resize: 'vertical',
                      marginBottom: 10,
                    }}
                  />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => handleCopyShare(shareText)}
                      style={{
                        padding: '7px 13px',
                        borderRadius: 7,
                        border: '1px solid #0F172A',
                        background: '#0F172A',
                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {copiedFlag ? 'Mesaj Kopye!' : 'Kopye Mesaj la'}
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '7px 13px',
                        borderRadius: 7,
                        border: '1px solid #059669',
                        background: '#059669',
                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      Voye sou WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyShare(`#${detailPkg.order_number}`)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: 7,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#334155',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Kopye Nimewo Sèlman
                    </button>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div style={{
                padding: '12px 22px',
                borderTop: '1px solid #E2E8F0',
                background: '#FFFFFF',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  {st !== 'DELIVERED' && st !== 'CANCELLED' && (
                    <button
                      onClick={() => {
                        const target = detailPkg;
                        setDetailPkg(null);
                        setDriverSearch('');
                        setAssignModalPkg(target);
                      }}
                      style={{
                        padding: '7px 13px',
                        borderRadius: 7,
                        border: '1px solid #0F172A',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {detailPkg.courier_name ? 'Chanje Livrè' : 'Asiyen Livrè'}
                    </button>
                  )}
                </div>
                <button
                  onClick={() => setDetailPkg(null)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: 7,
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    color: '#334155',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Fèmen
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
