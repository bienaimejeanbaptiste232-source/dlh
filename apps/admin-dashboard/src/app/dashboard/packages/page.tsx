'use client';
import { useEffect, useState, useMemo } from 'react';
import {
  getPackages,
  getDrivers,
  assignPackageDriver,
  updatePackageStatus,
  updatePackageAdminNote,
  createAdminPackage,
  supabase,
} from '../../../lib/supabase';
import { parsePackageNotes, type PackagePayer } from '../../../lib/packageMeta';
import { useAuth } from '../../../contexts/AuthContext';
import { getAdminCredentials } from '../../../lib/adminAuth';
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

function buildPackageShareMessage(pkg: any, includePin = false): string {
  const code = pkg.order_number || pkg.id;
  const webBase = process.env.NEXT_PUBLIC_WEB_URL || 'https://dlh.ht';
  const trackUrl = `${webBase}/track/${encodeURIComponent(code)}`;
  const recipient = pkg.recipient_name ? ` pou ${pkg.recipient_name}` : '';
  const meta = parsePackageNotes(pkg.notes);
  const pinLine = includePin && meta.pin ? `\nKòd PIN sekirite pou resevwa pake a: ${meta.pin}` : '';
  return `Bonjou! Men nimewo kòmand Delivery Lakay ou a${recipient}: #${code}.${pinLine}\nOu ka swiv tout etap livrezon an dirèkteman (san bezwen kont) sou: ${trackUrl}`;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openPrintableTicket(pkg: any, includePin = false) {
  const code = pkg.order_number || pkg.id;
  const meta = parsePackageNotes(pkg.notes);
  const webBase = process.env.NEXT_PUBLIC_WEB_URL || 'https://dlh.ht';
  const trackUrl = `${webBase}/track/${encodeURIComponent(code)}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(trackUrl)}`;
  const total = Number(pkg.delivery_fee || 0) + Number(pkg.service_fee ?? 50);
  const payerText = meta.payer === 'RECEIVER' ? 'Destinatè ap peye (a livrezon)' : 'Ekspeditè ap peye (nan ramasaj)';

  const w = window.open('', '_blank', 'width=460,height=680');
  if (!w) {
    alert('Tanpri otorize fenèt pop-up pou enprime tikè a.');
    return;
  }
  w.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Tikè Koli #${escapeHtml(code)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 20px; color: #0F172A; }
    .ticket { max-width: 360px; margin: 0 auto; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px; }
    .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed #CBD5E1; padding-bottom: 12px; margin-bottom: 12px; }
    .brand { font-weight: 800; font-size: 16px; }
    .code { font-family: monospace; font-weight: 800; font-size: 15px; }
    .section { margin-bottom: 10px; font-size: 12px; line-height: 1.45; }
    .label { font-size: 10px; font-weight: 700; color: #64748B; text-transform: uppercase; letter-spacing: 0.04em; }
    .box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px; margin-bottom: 10px; }
    .row { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px; }
    .qr { text-align: center; margin-top: 12px; padding-top: 12px; border-top: 1px dashed #CBD5E1; }
    @media print { body { padding: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="head">
      <div>
        <div class="brand">Delivery Lakay</div>
        <div style="font-size:11px;color:#64748B;">Tikè Kourye Pake</div>
      </div>
      <div style="text-align:right;">
        <div class="code">#${escapeHtml(code)}</div>
        <div style="font-size:10px;color:#64748B;margin-top:2px;">${escapeHtml(new Date(pkg.created_at || Date.now()).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</div>
      </div>
    </div>

    <div class="section">
      <div class="label">Ramasaj (Ekspeditè)</div>
      <strong>${escapeHtml(pkg.pickup_contact_name || pkg.customer_name || 'Kliyan')}</strong> &bull; ${escapeHtml(pkg.pickup_contact_phone || pkg.customer_phone || '')}<br/>
      ${escapeHtml(pkg.pickup_address || '')}
    </div>

    <div class="section">
      <div class="label">Livrezon (Destinatè)</div>
      <strong>${escapeHtml(pkg.recipient_name || 'Destinatè')}</strong> &bull; ${escapeHtml(pkg.recipient_phone || '')}<br/>
      ${escapeHtml(pkg.dropoff_address || '')}
    </div>

    <div class="box">
      <div class="label">Kontni</div>
      <div style="font-size:12px;font-weight:600;margin-bottom:6px;">${escapeHtml(pkg.package_description || pkg.package_size || 'Koli')}</div>
      <div class="row"><span>Peman:</span><strong>${escapeHtml(payerText)}</strong></div>
      ${meta.pickupTime ? `<div class="row"><span>Lè Ramasaj:</span><strong>${escapeHtml(meta.pickupTime)}</strong></div>` : ''}
      <div class="row"><span>Total Frè:</span><strong>${total.toLocaleString()} HTG</strong></div>
      ${includePin && meta.pin ? `<div class="row"><span>Kòd PIN Sekirite:</span><strong style="font-family:monospace;font-size:15px;">${escapeHtml(meta.pin)}</strong></div>` : ''}
    </div>

    <div class="qr">
      <img src="${qrUrl}" width="120" height="120" alt="QR Swivi" />
      <div style="font-size:10px;color:#64748B;margin-top:4px;">Eskane pou swiv koli a an dirèk</div>
    </div>
  </div>
  <div class="no-print" style="text-align:center;margin-top:14px;">
    <button onclick="window.print()" style="padding:8px 16px;border-radius:6px;border:1px solid #0F172A;background:#0F172A;color:#fff;font-weight:600;cursor:pointer;">Enprime Tikè a</button>
  </div>
  <script>setTimeout(() => window.print(), 400);</script>
</body>
</html>`);
  w.document.close();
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
  const { user } = useAuth();
  const isFullAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const [revealedPins, setRevealedPins] = useState<Record<string, boolean>>({});
  const [pinAuthTargetId, setPinAuthTargetId] = useState<string | null>(null);
  const [pinAuthPass, setPinAuthPass] = useState('');
  const [pinAuthError, setPinAuthError] = useState('');
  const [pinAuthLoading, setPinAuthLoading] = useState(false);

  const [packages, setPackages] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | 'WEEK'>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'fee_desc' | 'fee_asc'>('newest');
  const [search, setSearch] = useState('');
  const [assignModalPkg, setAssignModalPkg] = useState<any | null>(null);
  const [detailPkg, setDetailPkg] = useState<any | null>(null);
  const [shareText, setShareText] = useState('');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [adminNoteInput, setAdminNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedMsg, setNoteSavedMsg] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    pickup_contact_name: '',
    pickup_contact_phone: '',
    pickup_address: '',
    recipient_name: '',
    recipient_phone: '',
    dropoff_address: '',
    package_size: 'SMALL',
    package_description: '',
    delivery_fee: '475',
    service_fee: '50',
    payment_method: 'CASH_ON_DELIVERY',
    payer: 'SENDER' as PackagePayer,
    pickup_time: 'Kounye a (30-60 min)',
    client_notes: '',
    admin_note: '',
    driverId: '',
  });
  const [driverSearch, setDriverSearch] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

  function openDetail(pkg: any) {
    const parsed = parsePackageNotes(pkg.notes);
    setDetailPkg(pkg);
    setShareText(buildPackageShareMessage(pkg, Boolean(revealedPins[pkg.id])));
    setAdminNoteInput(parsed.adminNote || '');
    setNoteSavedMsg(false);
    setCopiedFlag(false);
  }

  function requestRevealPin(pkgId: string) {
    if (isFullAdmin) {
      setRevealedPins(prev => {
        const next = { ...prev, [pkgId]: true };
        if (detailPkg && detailPkg.id === pkgId) {
          setShareText(buildPackageShareMessage(detailPkg, true));
        }
        return next;
      });
      return;
    }
    setPinAuthTargetId(pkgId);
    setPinAuthPass('');
    setPinAuthError('');
  }

  async function handleAuthorizePin(e: React.FormEvent) {
    e.preventDefault();
    if (!pinAuthTargetId) return;
    setPinAuthLoading(true);
    setPinAuthError('');
    try {
      const creds = await getAdminCredentials();
      if (pinAuthPass.trim() && pinAuthPass.trim() === (creds.password || 'admin')) {
        const targetId = pinAuthTargetId;
        setRevealedPins(prev => ({ ...prev, [targetId]: true }));
        if (detailPkg && detailPkg.id === targetId) {
          setShareText(buildPackageShareMessage(detailPkg, true));
        }
        setPinAuthTargetId(null);
        setPinAuthPass('');
      } else {
        setPinAuthError('Mo pas otorizasyon sistèm nan pa bon!');
      }
    } catch {
      setPinAuthError('Erè verifikasyon otorizasyon sistèm.');
    } finally {
      setPinAuthLoading(false);
    }
  }

  async function handleSaveAdminNote() {
    if (!detailPkg) return;
    setSavingNote(true);
    try {
      await updatePackageAdminNote(detailPkg.id, adminNoteInput);
      setNoteSavedMsg(true);
      setTimeout(() => setNoteSavedMsg(false), 2500);
      await loadAll();
    } catch (err: any) {
      alert('Erè anrejistreman nòt: ' + (err?.message || err));
    } finally {
      setSavingNote(false);
    }
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    if (!createForm.pickup_contact_phone.trim() || !createForm.pickup_address.trim() || !createForm.recipient_phone.trim() || !createForm.dropoff_address.trim()) {
      alert('Tanpri ranpli telefòn ak adrès ramasaj ak livrezon yo.');
      return;
    }
    setActionLoading(true);
    try {
      const chosenDriver = drivers.find(d => (d.driverId || d.userId) === createForm.driverId);
      const created = await createAdminPackage({
        pickup_contact_name: createForm.pickup_contact_name.trim() || 'Kliyan',
        pickup_contact_phone: createForm.pickup_contact_phone.trim(),
        pickup_address: createForm.pickup_address.trim(),
        recipient_name: createForm.recipient_name.trim() || 'Destinatè',
        recipient_phone: createForm.recipient_phone.trim(),
        dropoff_address: createForm.dropoff_address.trim(),
        package_size: createForm.package_size,
        package_description: createForm.package_description.trim() || createForm.package_size,
        delivery_fee: Number(createForm.delivery_fee || 475),
        service_fee: Number(createForm.service_fee || 50),
        payment_method: createForm.payment_method,
        payer: createForm.payer,
        pickup_time: createForm.pickup_time.trim() || 'Kounye a (30-60 min)',
        client_notes: createForm.client_notes.trim(),
        admin_note: createForm.admin_note.trim(),
        driver: chosenDriver
          ? { id: chosenDriver.driverId || chosenDriver.userId, name: chosenDriver.name, phone: chosenDriver.phone }
          : null,
      });
      setShowCreateModal(false);
      setCreateForm({
        pickup_contact_name: '',
        pickup_contact_phone: '',
        pickup_address: '',
        recipient_name: '',
        recipient_phone: '',
        dropoff_address: '',
        package_size: 'SMALL',
        package_description: '',
        delivery_fee: '475',
        service_fee: '50',
        payment_method: 'CASH_ON_DELIVERY',
        payer: 'SENDER',
        pickup_time: 'Kounye a (30-60 min)',
        client_notes: '',
        admin_note: '',
        driverId: '',
      });
      await loadAll();
      if (created) openDetail(created);
    } catch (err: any) {
      alert('Erè kreyasyon koli: ' + (err?.message || err));
    } finally {
      setActionLoading(false);
    }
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
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;

    const list = packages.filter(p => {
      const st = (p.status || 'PENDING').toUpperCase();
      const matchStatus =
        filterStatus === 'ALL' ||
        st === filterStatus ||
        (filterStatus === 'DRIVER_ASSIGNED' && st === 'ASSIGNED') ||
        (filterStatus === 'PICKED_UP' && st === 'IN_TRANSIT');
      if (!matchStatus) return false;

      if (dateFilter !== 'ALL' && p.created_at) {
        const ts = new Date(p.created_at).getTime();
        if (dateFilter === 'TODAY' && ts < startOfToday) return false;
        if (dateFilter === 'WEEK' && ts < sevenDaysAgo) return false;
      }

      if (!q) return true;
      return (
        (p.order_number || '').toLowerCase().includes(q) ||
        (p.customer_name || '').toLowerCase().includes(q) ||
        (p.customer_phone || '').toLowerCase().includes(q) ||
        (p.pickup_contact_name || '').toLowerCase().includes(q) ||
        (p.pickup_contact_phone || '').toLowerCase().includes(q) ||
        (p.pickup_address || '').toLowerCase().includes(q) ||
        (p.dropoff_address || '').toLowerCase().includes(q) ||
        (p.recipient_name || '').toLowerCase().includes(q) ||
        (p.recipient_phone || '').toLowerCase().includes(q) ||
        (p.courier_name || '').toLowerCase().includes(q) ||
        (p.courier_phone || '').toLowerCase().includes(q) ||
        (p.package_description || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      }
      if (sortBy === 'fee_desc') {
        const fa = Number(a.delivery_fee || 0) + Number(a.service_fee ?? 50);
        const fb = Number(b.delivery_fee || 0) + Number(b.service_fee ?? 50);
        return fb - fa;
      }
      if (sortBy === 'fee_asc') {
        const fa = Number(a.delivery_fee || 0) + Number(a.service_fee ?? 50);
        const fb = Number(b.delivery_fee || 0) + Number(b.service_fee ?? 50);
        return fa - fb;
      }
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });

    return list;
  }, [packages, filterStatus, dateFilter, sortBy, search]);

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
        <div className="topbar-actions" style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setShowCreateModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              padding: '7px 14px',
              background: '#0F172A',
              border: '1px solid #0F172A',
              borderRadius: 8,
              color: '#FFFFFF',
              cursor: 'pointer',
            }}
          >
            <span>+ Nouvo Koli</span>
          </button>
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

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={dateFilter}
              onChange={e => setDateFilter(e.target.value as 'ALL' | 'TODAY' | 'WEEK')}
              aria-label="Filtre pa dat"
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                color: '#334155',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <option value="ALL">Tout Dat</option>
              <option value="TODAY">Jodi a</option>
              <option value="WEEK">7 Dènye Jou</option>
            </select>

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as 'newest' | 'oldest' | 'fee_desc' | 'fee_asc')}
              aria-label="Klase pa"
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                color: '#334155',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <option value="newest">Pi resan an premye</option>
              <option value="oldest">Pi ansyen an premye</option>
              <option value="fee_desc">Pri pi wo an premye</option>
              <option value="fee_asc">Pri pi ba an premye</option>
            </select>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 8,
              padding: '0 12px',
              minWidth: 250,
            }}>
              <IconSearch size={14} color="#94A3B8" />
              <input
                type="text"
                placeholder="Chèche #DLH-PKG, non, adrès, tel, livrè..."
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

            <span style={{ fontSize: 12, color: '#64748B', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
              {filtered.length} / {packages.length} koli
            </span>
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
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Kòmand & Lè</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Estati & Livrè</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Trajè (Ramasaj &rarr; Livrezon)</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Kontni & PIN</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Frè & Peman</th>
                    <th style={{ padding: '11px 16px', fontSize: 11, fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Aksyon</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(pkg => {
                    const st = (pkg.status || 'PENDING').toUpperCase();
                    const meta = STATUS_META[st] || { label: st, color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' };
                    const total = Number(pkg.delivery_fee || 0) + Number(pkg.service_fee ?? 50);
                    const pMeta = parsePackageNotes(pkg.notes);
                    return (
                      <tr
                        key={pkg.id}
                        onClick={() => openDetail(pkg)}
                        style={{ borderBottom: '1px solid #F1F5F9', verticalAlign: 'top', cursor: 'pointer' }}
                      >
                        {/* 1. Kòmand & Lè */}
                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: '#0F172A' }}>
                            #{pkg.order_number}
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
                          {pMeta.pickupTime && (
                            <div style={{ marginTop: 5 }}>
                              <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: '#EFF6FF', color: '#1D4ED8' }}>
                                Ramasaj: {pMeta.pickupTime}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* 2. Estati & Livrè */}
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
                              marginBottom: 6,
                            }}
                          >
                            {meta.label}
                          </span>
                          <div style={{ fontSize: 12 }}>
                            {pkg.courier_name ? (
                              <div>
                                <div style={{ fontWeight: 600, color: '#0F172A' }}>{pkg.courier_name}</div>
                                <div style={{ color: '#64748B', fontSize: 11, marginTop: 1, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <IconPhone size={10} color="#94A3B8" />
                                  <span>{pkg.courier_phone}</span>
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: '#94A3B8', fontSize: 11, fontStyle: 'italic' }}>Livrè poko asiyen</span>
                            )}
                          </div>
                        </td>

                        {/* 3. Trajè (Ramasaj -> Livrezon) */}
                        <td style={{ padding: '14px 16px', minWidth: 250, maxWidth: 330 }}>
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

                        {/* 4. Kontni & PIN */}
                        <td style={{ padding: '14px 16px', fontSize: 12, maxWidth: 220 }}>
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>
                            {pkg.package_description || pkg.package_size || 'Koli'}
                          </div>
                          <div style={{ color: '#64748B', marginTop: 2 }}>
                            {pkg.package_size}{pkg.estimated_weight ? ` • ${pkg.estimated_weight}` : ''}
                          </div>
                          {pMeta.pin && (
                            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: revealedPins[pkg.id] ? '#FFF7ED' : '#F1F5F9', color: revealedPins[pkg.id] ? '#C2410C' : '#475569', fontFamily: 'monospace' }}>
                                PIN: {revealedPins[pkg.id] ? pMeta.pin : '••••'}
                              </span>
                              {!revealedPins[pkg.id] && (
                                <button
                                  type="button"
                                  onClick={() => requestRevealPin(pkg.id)}
                                  style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 4, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', cursor: 'pointer' }}
                                >
                                  {isFullAdmin ? 'Wè PIN' : 'Otorize'}
                                </button>
                              )}
                            </div>
                          )}
                          {pMeta.clientNotes && (
                            <div style={{ color: '#B45309', marginTop: 4, fontSize: 11 }}>
                              Nòt: {pMeta.clientNotes}
                            </div>
                          )}
                        </td>

                        {/* 5. Frè & Peman */}
                        <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                            {total.toLocaleString()} HTG
                          </div>
                          <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                            {pkg.payment_method === 'CASH_ON_DELIVERY' ? 'Kach' : pkg.payment_method || 'Kach'}
                          </div>
                          <div style={{ marginTop: 4 }}>
                            <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 4, background: '#F1F5F9', color: '#334155' }}>
                              {pMeta.payer === 'RECEIVER' ? 'Destinatè ap peye' : 'Ekspeditè ap peye'}
                            </span>
                          </div>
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
                    {(() => {
                      const pMeta = parsePackageNotes(detailPkg.notes);
                      return (
                        <>
                          <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                            Ki moun k ap peye:{' '}
                            <strong>{pMeta.payer === 'RECEIVER' ? 'Destinatè a (lè l rive)' : 'Ekspeditè a (nan ramasaj)'}</strong>
                          </div>
                          {pMeta.pickupTime && (
                            <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                              Lè Ramasaj mande:{' '}
                              <strong style={{ color: '#1D4ED8' }}>{pMeta.pickupTime}</strong>
                            </div>
                          )}
                          {pMeta.pin && (
                            <div style={{ fontSize: 12, color: '#475569', marginTop: 5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span>Kòd PIN Sekirite:</span>
                              {revealedPins[detailPkg.id] ? (
                                <strong style={{ fontFamily: 'monospace', color: '#C2410C', fontSize: 13 }}>{pMeta.pin}</strong>
                              ) : (
                                <>
                                  <strong style={{ fontFamily: 'monospace', color: '#64748B', fontSize: 13 }}>••••</strong>
                                  <button
                                    type="button"
                                    onClick={() => requestRevealPin(detailPkg.id)}
                                    style={{
                                      padding: '2px 8px',
                                      borderRadius: 5,
                                      border: '1px solid #CBD5E1',
                                      background: '#FFFFFF',
                                      color: '#0F172A',
                                      fontSize: 11,
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isFullAdmin ? 'Wè PIN' : 'Mande Otorizasyon Sistèm'}
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                          {pMeta.clientNotes && (
                            <div style={{
                              marginTop: 8,
                              padding: '8px 10px',
                              borderRadius: 7,
                              background: '#FFFBEB',
                              border: '1px solid #FDE68A',
                              fontSize: 12,
                              color: '#92400E',
                            }}>
                              <strong>Nòt kliyan:</strong> {pMeta.clientNotes}
                            </div>
                          )}
                        </>
                      );
                    })()}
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

                {/* Status History & Internal Dispatcher Note */}
                {(() => {
                  const pMeta = parsePackageNotes(detailPkg.notes);
                  const historyList = pMeta.history.length > 0
                    ? pMeta.history
                    : [{ status: detailPkg.status || 'PENDING', at: detailPkg.updated_at || detailPkg.created_at }];
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
                      <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 8 }}>
                          Istorik Etap yo
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {historyList.map((h, i) => {
                            const hMeta = STATUS_META[(h.status || '').toUpperCase()];
                            return (
                              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, gap: 8 }}>
                                <span style={{ fontWeight: 600, color: '#0F172A' }}>{hMeta?.label || h.status}</span>
                                <span style={{ color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
                                  {h.at ? new Date(h.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 16px' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 6 }}>
                          Nòt Entèn Ekip Dispatch
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Ekri yon nòt entèn pou dispatch la (kliyan pa wè l)..."
                          value={adminNoteInput}
                          onChange={e => setAdminNoteInput(e.target.value)}
                          style={{
                            width: '100%',
                            borderRadius: 7,
                            border: '1px solid #CBD5E1',
                            padding: '7px 9px',
                            fontSize: 12,
                            color: '#0F172A',
                            fontFamily: 'inherit',
                            marginBottom: 8,
                          }}
                        />
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={handleSaveAdminNote}
                          style={{
                            padding: '5px 11px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {savingNote ? 'Ap anrejistre...' : noteSavedMsg ? 'Nòt Anrejistre!' : 'Anrejistre Nòt'}
                        </button>
                      </div>
                    </div>
                  );
                })()}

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
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => openPrintableTicket(detailPkg, Boolean(revealedPins[detailPkg.id]))}
                    style={{
                      padding: '7px 13px',
                      borderRadius: 7,
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Enprime Tikè (QR)
                  </button>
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

      {/* Create Package Modal (Admin / WhatsApp / Phone) */}
      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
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
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleCreatePackage}
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              width: '100%',
              maxWidth: 560,
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 44px rgba(15, 23, 42, 0.18)',
              overflow: 'hidden',
            }}
          >
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid #E2E8F0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0F172A' }}>
                  Nouvo Koli (Telefòn / WhatsApp)
                </h3>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                  Kòd PIN sekirite 4 chif ap jenere otomatikman.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 8,
                  width: 30,
                  height: 30,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#475569',
                }}
              >
                <IconX size={15} />
              </button>
            </div>

            <div style={{ padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Non Ekspeditè</label>
                  <input
                    type="text"
                    placeholder="Ex: Jean Marc"
                    value={createForm.pickup_contact_name}
                    onChange={e => setCreateForm(f => ({ ...f, pickup_contact_name: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Tel Ekspeditè *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+509..."
                    value={createForm.pickup_contact_phone}
                    onChange={e => setCreateForm(f => ({ ...f, pickup_contact_phone: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Adrès Ramasaj *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Sant Vil, Rue 20 A"
                  value={createForm.pickup_address}
                  onChange={e => setCreateForm(f => ({ ...f, pickup_address: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Non Destinatè</label>
                  <input
                    type="text"
                    placeholder="Ex: Nadège Pierre"
                    value={createForm.recipient_name}
                    onChange={e => setCreateForm(f => ({ ...f, recipient_name: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Tel Destinatè *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+509..."
                    value={createForm.recipient_phone}
                    onChange={e => setCreateForm(f => ({ ...f, recipient_phone: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Adrès Livrezon *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Haut-du-Cap, Près Barrière"
                  value={createForm.dropoff_address}
                  onChange={e => setCreateForm(f => ({ ...f, dropoff_address: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Gwosè</label>
                  <select
                    value={createForm.package_size}
                    onChange={e => setCreateForm(f => ({ ...f, package_size: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
                  >
                    <option value="SMALL">Ti Pake</option>
                    <option value="MEDIUM">Mwayen</option>
                    <option value="LARGE">Gwo Pake</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Deskripsyon Kontni</label>
                  <input
                    type="text"
                    placeholder="Ex: Anvlòp dokiman, telefòn..."
                    value={createForm.package_description}
                    onChange={e => setCreateForm(f => ({ ...f, package_description: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Frè Livrezon (HTG)</label>
                  <input
                    type="number"
                    value={createForm.delivery_fee}
                    onChange={e => setCreateForm(f => ({ ...f, delivery_fee: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Frè Sèvis (HTG)</label>
                  <input
                    type="number"
                    value={createForm.service_fee}
                    onChange={e => setCreateForm(f => ({ ...f, service_fee: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Ki Moun k ap Peye</label>
                  <select
                    value={createForm.payer}
                    onChange={e => setCreateForm(f => ({ ...f, payer: e.target.value as PackagePayer }))}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
                  >
                    <option value="SENDER">Ekspeditè</option>
                    <option value="RECEIVER">Destinatè</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Lè Ramasaj</label>
                <input
                  type="text"
                  placeholder="Ex: Kounye a (30-60 min) oswa Jodi a a 14:00"
                  value={createForm.pickup_time}
                  onChange={e => setCreateForm(f => ({ ...f, pickup_time: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Asiyen Livrè Touswit (Opsyonèl)</label>
                <select
                  value={createForm.driverId}
                  onChange={e => setCreateForm(f => ({ ...f, driverId: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
                >
                  <option value="">-- Kite an atant (Ap Tann Livrè) --</option>
                  {drivers.filter(d => d.isApproved).map(d => (
                    <option key={d.driverId} value={d.driverId || d.userId}>
                      {d.name} ({d.status === 'ONLINE' ? 'An liy' : 'Hò liy'}) — {d.phone}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Nòt Entèn Dispatch (Opsyonèl)</label>
                <input
                  type="text"
                  placeholder="Ex: Kliyan rele sou WhatsApp..."
                  value={createForm.admin_note}
                  onChange={e => setCreateForm(f => ({ ...f, admin_note: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </div>
            </div>

            <div style={{
              padding: '12px 20px',
              borderTop: '1px solid #E2E8F0',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              background: '#F8FAFC',
            }}>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{ padding: '7px 14px', borderRadius: 7, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Anile
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                style={{ padding: '7px 16px', borderRadius: 7, border: '1px solid #0F172A', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                {actionLoading ? 'Ap anrejistre...' : 'Kreye Koli a'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* System Authorization Modal for revealing PIN */}
      {pinAuthTargetId && (
        <div
          onClick={() => setPinAuthTargetId(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: 16,
          }}
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleAuthorizePin}
            style={{
              background: '#FFFFFF',
              borderRadius: 12,
              width: '100%',
              maxWidth: 400,
              padding: 20,
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 44px rgba(15, 23, 42, 0.18)',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
              Otorizasyon Sistèm Obligatwa
            </div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 14, lineHeight: 1.45 }}>
              Kòd PIN sekirite kliyan an pwoteje. Antre mo pas otorizasyon admin/sistèm nan pou w ka wè l.
            </div>
            <input
              type="password"
              autoFocus
              required
              placeholder="Mo pas otorizasyon sistèm..."
              value={pinAuthPass}
              onChange={e => setPinAuthPass(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                fontSize: 13,
                marginBottom: 10,
                boxSizing: 'border-box',
              }}
            />
            {pinAuthError && (
              <div style={{
                marginBottom: 10,
                padding: '7px 10px',
                borderRadius: 7,
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#DC2626',
                fontSize: 12,
                fontWeight: 600,
              }}>
                {pinAuthError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setPinAuthTargetId(null)}
                style={{ padding: '7px 12px', borderRadius: 7, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Anile
              </button>
              <button
                type="submit"
                disabled={pinAuthLoading}
                style={{ padding: '7px 14px', borderRadius: 7, border: '1px solid #0F172A', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                {pinAuthLoading ? 'Ap verifye...' : 'Otorize & Wè PIN'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
