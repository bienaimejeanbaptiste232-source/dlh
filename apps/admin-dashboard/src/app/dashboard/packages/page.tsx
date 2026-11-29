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
  IconCheck,
  IconClock,
  IconMapPin,
  IconPhone,
  IconDrivers,
  IconX,
} from '../../../components/Icons';

const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  PENDING: { label: 'Ap Tann Livrè', color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  ASSIGNED: { label: 'Livrè Asiyen', color: '#3b82f6', bg: 'rgba(59,130,246,0.14)' },
  DRIVER_ASSIGNED: { label: 'Livrè Asiyen', color: '#3b82f6', bg: 'rgba(59,130,246,0.14)' },
  PICKED_UP: { label: 'Pake Ranmase', color: '#FF6000', bg: 'rgba(255,96,0,0.14)' },
  IN_TRANSIT: { label: 'An Wout', color: '#a855f7', bg: 'rgba(168,85,247,0.14)' },
  DELIVERED: { label: 'Livre ak Siksè', color: '#10b981', bg: 'rgba(16,185,129,0.14)' },
  CANCELLED: { label: 'Anile', color: '#ef4444', bg: 'rgba(239,68,68,0.14)' },
};

export default function PackagesPage() {
  const [packages, setPackages] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [assignModalPkg, setAssignModalPkg] = useState<any | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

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
    const pending = packages.filter(p => p.status === 'PENDING').length;
    const active = packages.filter(p =>
      ['PENDING', 'ASSIGNED', 'DRIVER_ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(p.status)
    ).length;
    const delivered = packages.filter(p => p.status === 'DELIVERED').length;
    const revenue = packages
      .filter(p => p.status !== 'CANCELLED')
      .reduce((s, p) => s + Number(p.delivery_fee || 0) + Number(p.service_fee ?? 50), 0);
    return { total: packages.length, pending, active, delivered, revenue };
  }, [packages]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter(p => {
      const st = (p.status || 'PENDING').toUpperCase();
      const matchStatus =
        filterStatus === 'ALL' ||
        st === filterStatus ||
        (filterStatus === 'DRIVER_ASSIGNED' && st === 'ASSIGNED');
      if (!matchStatus) return false;
      if (!q) return true;
      return (
        (p.order_number || '').toLowerCase().includes(q) ||
        (p.customer_name || '').toLowerCase().includes(q) ||
        (p.pickup_address || '').toLowerCase().includes(q) ||
        (p.dropoff_address || '').toLowerCase().includes(q) ||
        (p.recipient_name || '').toLowerCase().includes(q) ||
        (p.recipient_phone || '').toLowerCase().includes(q) ||
        (p.courier_name || '').toLowerCase().includes(q)
      );
    });
  }, [packages, filterStatus, search]);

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
            <div
              style={{
                width: 34, height: 34, borderRadius: 10,
                background: 'var(--gradient-brand)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <IconOrders size={18} color="#FFFFFF" />
            </div>
            <span>Colis & Coursiers (Voye Pake)</span>
          </div>
          <div className="topbar-subtitle">
            Temps réel Supabase &bull; {packages.length} colis enregistrés &bull; Synchro{' '}
            {lastRefreshed.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        </div>
        <div className="topbar-actions">
          <button
            className="btn btn-sm btn-secondary"
            onClick={loadAll}
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '7px 14px' }}
          >
            <IconRefresh size={13} color="currentColor" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      <div className="page-container">
        {/* KPIs */}
        <div className="stats-grid" style={{ marginBottom: 24 }}>
          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-card-label">Total Colis</span>
              <div className="stat-card-icon pink"><IconOrders size={18} color="#FF4D26" /></div>
            </div>
            <div className="stat-card-value">{metrics.total}</div>
            <div className="stat-card-sub">Demandes de ramassage client</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-card-label">En Attente (À Dispatcher)</span>
              <div className="stat-card-icon orange"><IconClock size={18} color="#f59e0b" /></div>
            </div>
            <div className="stat-card-value" style={{ color: '#f59e0b' }}>{metrics.pending}</div>
            <div className="stat-card-sub">{metrics.active} colis actifs au total</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-card-label">Livrés</span>
              <div className="stat-card-icon green"><IconCheck size={18} color="#10b981" /></div>
            </div>
            <div className="stat-card-value" style={{ color: '#10b981' }}>{metrics.delivered}</div>
            <div className="stat-card-sub">Colis remis aux destinataires</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-card-label">Revenus Coursier</span>
              <div className="stat-card-icon blue"><IconDrivers size={18} color="#3b82f6" /></div>
            </div>
            <div className="stat-card-value" style={{ fontSize: 22 }}>
              {metrics.revenue.toLocaleString()} <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>HTG</span>
            </div>
            <div className="stat-card-sub">Frais de livraison + service</div>
          </div>
        </div>

        {/* Filters */}
        <div
          className="card mb-4"
          style={{
            padding: '16px 20px',
            background: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--border-radius)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                { key: 'ALL', label: 'Tous' },
                { key: 'PENDING', label: 'En attente' },
                { key: 'DRIVER_ASSIGNED', label: 'Livreur assigné' },
                { key: 'PICKED_UP', label: 'Récupéré' },
                { key: 'DELIVERED', label: 'Livré' },
                { key: 'CANCELLED', label: 'Annulé' },
              ].map(t => (
                <button
                  key={t.key}
                  onClick={() => setFilterStatus(t.key)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: filterStatus === t.key ? '1px solid #FF6000' : '1px solid var(--border-subtle)',
                    background: filterStatus === t.key ? 'rgba(255,96,0,0.14)' : 'var(--surface-3)',
                    color: filterStatus === t.key ? '#FF6000' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', minWidth: 240 }}>
              <IconSearch size={14} color="var(--text-muted)" />
              <input
                type="text"
                placeholder="Rechercher #DLH-PKG, adresse, tél..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{
                  marginLeft: 8,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--surface-1)',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                  width: 240,
                }}
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
              Chargement des colis...
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
              Aucun colis trouvé pour ce filtre.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>N° Colis</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Expéditeur / Ramassage</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Destinataire / Livraison</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Description</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Livreur</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Frais</th>
                    <th style={{ textAlign: 'left', padding: '12px 16px' }}>Statut</th>
                    <th style={{ textAlign: 'right', padding: '12px 16px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(pkg => {
                    const st = (pkg.status || 'PENDING').toUpperCase();
                    const meta = STATUS_META[st] || { label: st, color: '#64748b', bg: 'rgba(100,116,139,0.12)' };
                    const total = Number(pkg.delivery_fee || 0) + Number(pkg.service_fee ?? 50);
                    return (
                      <tr key={pkg.id} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 800 }}>
                          {pkg.order_number}
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                            {pkg.created_at ? new Date(pkg.created_at).toLocaleString('fr-FR') : ''}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: 13 }}>
                          <div style={{ fontWeight: 700 }}>{pkg.pickup_contact_name || pkg.customer_name || 'Client'}</div>
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{pkg.pickup_contact_phone || pkg.customer_phone || ''}</div>
                          <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                            <IconMapPin size={12} color="#FF6000" /> {pkg.pickup_address}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: 13 }}>
                          <div style={{ fontWeight: 700 }}>{pkg.recipient_name || 'Destinataire'}</div>
                          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                            <IconPhone size={11} /> {pkg.recipient_phone}
                          </div>
                          <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                            <IconMapPin size={12} color="#10b981" /> {pkg.dropoff_address}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: 12 }}>
                          <div style={{ fontWeight: 700 }}>{pkg.package_description || pkg.package_size}</div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {pkg.package_size} {pkg.estimated_weight ? `• ${pkg.estimated_weight}` : ''}
                          </div>
                          {pkg.notes && (
                            <div style={{ color: '#f59e0b', marginTop: 2 }}>Note: {pkg.notes}</div>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: 12 }}>
                          {pkg.courier_name ? (
                            <div>
                              <div style={{ fontWeight: 700, color: '#3b82f6' }}>{pkg.courier_name}</div>
                              <div style={{ color: 'var(--text-muted)' }}>{pkg.courier_phone}</div>
                            </div>
                          ) : (
                            <span style={{ color: '#f59e0b', fontWeight: 700 }}>Non assigné</span>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: 800, color: '#FF6000' }}>
                          {total.toLocaleString()} HTG
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>{pkg.payment_method}</div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{
                            background: meta.bg,
                            color: meta.color,
                            padding: '4px 10px',
                            borderRadius: 20,
                            fontSize: 11,
                            fontWeight: 800,
                            whiteSpace: 'nowrap',
                          }}>
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            {st !== 'DELIVERED' && st !== 'CANCELLED' && (
                              <button
                                disabled={actionLoading}
                                onClick={() => setAssignModalPkg(pkg)}
                                style={{
                                  padding: '5px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
                                  background: '#2563eb', color: '#fff', fontSize: 11, fontWeight: 700,
                                }}
                              >
                                {pkg.courier_name ? 'Réassigner' : 'Assigner Livreur'}
                              </button>
                            )}
                            {(st === 'ASSIGNED' || st === 'DRIVER_ASSIGNED') && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'PICKED_UP')}
                                style={{
                                  padding: '5px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
                                  background: '#FF6000', color: '#fff', fontSize: 11, fontWeight: 700,
                                }}
                              >
                                Marquer Récupéré
                              </button>
                            )}
                            {(st === 'PICKED_UP' || st === 'IN_TRANSIT') && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'DELIVERED')}
                                style={{
                                  padding: '5px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
                                  background: '#10b981', color: '#fff', fontSize: 11, fontWeight: 700,
                                }}
                              >
                                Marquer Livré
                              </button>
                            )}
                            {st === 'PENDING' && (
                              <button
                                disabled={actionLoading}
                                onClick={() => handleStatus(pkg.id, 'CANCELLED')}
                                style={{
                                  padding: '5px 10px', borderRadius: 7, border: '1px solid #ef4444', cursor: 'pointer',
                                  background: 'transparent', color: '#ef4444', fontSize: 11, fontWeight: 700,
                                }}
                              >
                                Annuler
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
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--surface-1)', borderRadius: 16, padding: 24,
              maxWidth: 480, width: '100%', maxHeight: '80vh', overflowY: 'auto',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                Assigner un Livreur — {assignModalPkg.order_number}
              </h3>
              <button
                onClick={() => setAssignModalPkg(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <IconX size={18} />
              </button>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>
              Ramassage: <strong>{assignModalPkg.pickup_address}</strong><br />
              Livraison: <strong>{assignModalPkg.dropoff_address}</strong>
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {drivers.filter(d => d.isApproved).map(d => (
                <button
                  key={d.driverId}
                  disabled={actionLoading}
                  onClick={() => handleAssignDriver(d)}
                  style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '12px 14px', borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-2)', color: 'var(--text-primary)',
                    cursor: 'pointer', textAlign: 'left',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{d.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {d.phone} • {d.vehicleType} ({d.vehiclePlate || '—'})
                    </div>
                  </div>
                  <span style={{
                    fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 12,
                    background: d.status === 'ONLINE' ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.16)',
                    color: d.status === 'ONLINE' ? '#10b981' : '#94a3b8',
                  }}>
                    {d.status || 'OFFLINE'}
                  </span>
                </button>
              ))}
              {drivers.filter(d => d.isApproved).length === 0 && (
                <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                  Aucun livreur approuvé disponible.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
