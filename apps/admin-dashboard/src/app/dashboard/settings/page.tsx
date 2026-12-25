'use client';
import { useState, useEffect } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { getAdminCredentials } from '../../../lib/adminAuth';
import { IconSettings } from '../../../components/Icons';
import { getCashPaymentConfig, saveCashPaymentConfig, type CashPaymentConfig } from '../../../lib/supabase';

export default function SettingsSecurityPage() {
  const { user, changeCredentials } = useAuth();
  const [currentUsername, setCurrentUsername] = useState('admin');
  const [newUsername, setNewUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [cashConfig, setCashConfig] = useState<CashPaymentConfig>({
    mode: 'ALL',
    allowedCustomerIds: [],
    blockedCustomerIds: [],
  });
  const [cashSaving, setCashSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    setLoading(true);
    try {
      const [creds, cashCfg] = await Promise.all([getAdminCredentials(), getCashPaymentConfig()]);
      setCashConfig(cashCfg);
      const uName = creds.username || user?.username || 'admin';
      setCurrentUsername(uName);
      setNewUsername(uName);
      if (creds.updatedAt) {
        setLastUpdated(new Date(creds.updatedAt).toLocaleString('fr-HT', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }));
      }
    } catch (e: any) {
      console.warn('ErÃ¨ chajman paramÃ¨t sekirite:', e);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!currentPassword) {
      setErrorMsg('Tanpri antre modpas aktyÃ¨l la pou konfime idantite ou.');
      return;
    }

    if (!newUsername.trim() || newUsername.trim().length < 3) {
      setErrorMsg('Non itilizatÃ¨ a dwe gen omwen 3 karaktÃ¨.');
      return;
    }

    if (!newPassword) {
      setErrorMsg('Tanpri antre yon nouvo modpas.');
      return;
    }

    if (newPassword.length < 4) {
      setErrorMsg('Nouvo modpas la dwe gen omwen 4 karaktÃ¨.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('Nouvo modpas la ak konfimasyon an pa koresponn.');
      return;
    }

    setSaving(true);
    try {
      await changeCredentials(currentPassword, newUsername.trim(), newPassword.trim());
      setSuccessMsg('âœ… Modpas ak non itilizatÃ¨ a chanje avÃ¨k siksÃ¨! Ou ka itilize yo kounye a ni lokalman ni lÃ¨ ou an liy.');
      setCurrentUsername(newUsername.trim());
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setLastUpdated(new Date().toLocaleString('fr-HT', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }));
    } catch (err: any) {
      setErrorMsg(err.message || 'ErÃ¨ pandan anrejistreman nouvo idantifyan yo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dashboard-content" style={{ maxWidth: 1040, margin: '0 auto', padding: '24px 20px 60px' }}>
      {/* â”€â”€ Header â”€â”€ */}
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <div style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: 'rgba(79, 70, 229, 0.12)',
            color: '#4F46E5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <IconSettings />
          </div>
          <div>
            <h1 style={{ fontSize: '1.65rem', fontWeight: 900, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.4px' }}>
              ParamÃ¨tres & Sekirite Kont Admin
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              Jere aksÃ¨ ak idantifyan administratÃ¨ pou konekte ni lokalman ni an liy
            </p>
          </div>
        </div>
      </div>

      {/* â”€â”€ Status Banner Cards â”€â”€ */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: 16,
        marginBottom: 28,
      }}>
        {/* Card 1: Current Username */}
        <div style={{
          background: 'var(--card-bg, #FFFFFF)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          padding: '20px 22px',
          boxShadow: 'var(--shadow-xs)',
        }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.5px' }}>
            Non ItilizatÃ¨ AktyÃ¨l
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#4F46E5', marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>{currentUsername}</span>
            <span style={{
              fontSize: '0.6875rem',
              fontWeight: 800,
              background: 'rgba(22, 163, 74, 0.12)',
              color: '#16A34A',
              padding: '3px 8px',
              borderRadius: 20,
            }}>
              AKTIF
            </span>
          </div>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: 4 }}>
            WÃ²l: <strong>SUPER_ADMIN (AksÃ¨ KonplÃ¨)</strong>
          </div>
        </div>

        {/* Card 2: Sync Status */}
        <div style={{
          background: 'var(--card-bg, #FFFFFF)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          padding: '20px 22px',
          boxShadow: 'var(--shadow-xs)',
        }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.5px' }}>
            Eta Senkronizasyon
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#16A34A', marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>ðŸŒ An Liy & Lokal</span>
          </div>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: 4 }}>
            {lastUpdated ? `DÃ¨nye modifikasyon: ${lastUpdated}` : 'Konekte sou Supabase Cloud'}
          </div>
        </div>
      </div>

      {/* â”€â”€ Main Edit Form Box â”€â”€ */}
      <div style={{
        background: 'var(--card-bg, #FFFFFF)',
        border: '1px solid var(--border)',
        borderRadius: 20,
        padding: '28px 24px',
        boxShadow: 'var(--shadow-sm)',
        marginBottom: 28,
      }}>
        <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: 16, marginBottom: 24 }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Chanje Non ItilizatÃ¨ & Modpas
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            LÃ¨ ou chanje enfÃ²masyon sa yo, w ap itilize nouvo non itilizatÃ¨ ak modpas la pou w konekte sou nenpÃ²t navigatÃ¨ oswa aparÃ¨y.
          </p>
        </div>

        {/* Alerts */}
        {errorMsg && (
          <div style={{
            background: '#FEF2F2',
            border: '1px solid #FCA5A5',
            color: '#B91C1C',
            borderRadius: 12,
            padding: '14px 18px',
            fontSize: '0.875rem',
            fontWeight: 700,
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}>
            <span>âš ï¸</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div style={{
            background: '#F0FDF4',
            border: '1px solid #86EFAC',
            color: '#166534',
            borderRadius: 12,
            padding: '14px 18px',
            fontSize: '0.875rem',
            fontWeight: 700,
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}>
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Row 1: Username */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                Nouvo Non ItilizatÃ¨ (Username) *
              </label>
              <input
                type="text"
                className="form-input"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1.5px solid var(--border)',
                  fontSize: '0.9375rem',
                  outline: 'none',
                  background: 'var(--surface, #FFFFFF)',
                }}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="egz: admin, superadmin, jean..."
                required
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                Sa se non w ap tape sou paj koneksyon an
              </span>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Ansyen Modpas (Mot de passe actuel) *
                </label>
                <button
                  type="button"
                  onClick={() => setShowCurrent((p) => !p)}
                  style={{ background: 'none', border: 'none', color: '#4F46E5', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  {showCurrent ? 'Kache' : 'Montre'}
                </button>
              </div>
              <input
                type={showCurrent ? 'text' : 'password'}
                className="form-input"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1.5px solid var(--border)',
                  fontSize: '0.9375rem',
                  outline: 'none',
                  background: 'var(--surface, #FFFFFF)',
                }}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Antre ansyen modpas la"
                required
              />
            </div>
          </div>

          {/* Row 2: New Password & Confirm Password */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Nouvo Modpas (Nouveau mot de passe) *
                </label>
                <button
                  type="button"
                  onClick={() => setShowNew((p) => !p)}
                  style={{ background: 'none', border: 'none', color: '#4F46E5', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  {showNew ? 'Kache' : 'Montre'}
                </button>
              </div>
              <input
                type={showNew ? 'text' : 'password'}
                className="form-input"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1.5px solid var(--border)',
                  fontSize: '0.9375rem',
                  outline: 'none',
                  background: 'var(--surface, #FFFFFF)',
                }}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tape nouvo modpas ou chwazi a"
                required
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                Omwen 4 karaktÃ¨ pou sekirite
              </span>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Konfime Nouvo Modpas la *
                </label>
                <button
                  type="button"
                  onClick={() => setShowConfirm((p) => !p)}
                  style={{ background: 'none', border: 'none', color: '#4F46E5', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  {showConfirm ? 'Kache' : 'Montre'}
                </button>
              </div>
              <input
                type={showConfirm ? 'text' : 'password'}
                className="form-input"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1.5px solid var(--border)',
                  fontSize: '0.9375rem',
                  outline: 'none',
                  background: 'var(--surface, #FFFFFF)',
                }}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Tape nouvo modpas la ankÃ²"
                required
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                Dwe idantik ak nouvo modpas la
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 10 }}>
            <button
              type="submit"
              disabled={saving}
              style={{
                background: 'linear-gradient(135deg, #4F46E5 0%, #EA580C 100%)',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 12,
                padding: '13px 28px',
                fontSize: '0.9375rem',
                fontWeight: 800,
                cursor: saving ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 16px rgba(79, 70, 229, 0.35)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                transition: 'all 0.15s ease',
              }}
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  <span>Ap anrejistre...</span>
                </>
              ) : (
                <>
                  <span>ðŸ’¾</span>
                  <span>Anrejistre Chanjman Yo</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setSuccessMsg('');
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
              }}
              style={{
                background: 'transparent',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: '13px 20px',
                fontSize: '0.875rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Anile
            </button>
          </div>
        </form>
      </div>

      {/* â”€â”€ Cash-on-Delivery Control Card â”€â”€ */}
      <div style={{
        background: 'var(--surface-1)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 16,
        padding: '22px',
        marginBottom: 20,
      }}>
        <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: 6 }}>
          ðŸ’µ KontwÃ²l Peman Kach sou Livrezon
        </div>
        <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: 14 }}>
          Aktive oswa dezaktive peman kach pou tout moun, oubyen chwazi sÃ¨lman kliyan ou vle nan paj <strong>Kliyan</strong> yo.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {([
            { id: 'ALL', label: 'Aktive pou Tout Moun' },
            { id: 'WHITELIST_ONLY', label: 'SÃ¨lman Kliyan Otorize Yo' },
            { id: 'DISABLED', label: 'Dezaktive NÃ¨t (MonCash SÃ¨lman)' },
          ] as const).map(opt => (
            <button
              key={opt.id}
              type="button"
              disabled={cashSaving}
              onClick={async () => {
                setCashSaving(true);
                try {
                  const next = await saveCashPaymentConfig({ ...cashConfig, mode: opt.id });
                  setCashConfig(next);
                  setSuccessMsg(`MÃ²d peman kach la mete ajou: ${opt.label}`);
                } catch (err: any) {
                  setErrorMsg(err?.message || 'ErÃ¨ pandan anrejistreman mÃ²d kach la.');
                } finally {
                  setCashSaving(false);
                }
              }}
              className={`btn btn-sm ${cashConfig.mode === opt.id ? 'btn-primary' : 'btn-secondary'}`}
              style={{ fontSize: 13, fontWeight: 700 }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* â”€â”€ Security Advice & Help â”€â”€ */}
      <div style={{
        background: 'rgba(79, 70, 229, 0.04)',
        border: '1px solid rgba(79, 70, 229, 0.2)',
        borderRadius: 16,
        padding: '20px 22px',
      }}>
        <div style={{ fontSize: '0.875rem', fontWeight: 800, color: '#4F46E5', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>ðŸ”’</span>
          <span>KonsÃ¨y Sekirite & EnfÃ²masyon SÃ¨vÃ¨</span>
        </div>
        <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
          Modpas ak non itilizatÃ¨ sa yo konekte dirÃ¨kteman sou sÃ¨vÃ¨ Supabase sekirize a. LÃ¨ ou chanje yo, yo aplikab otomatikman kit ou konekte sou <strong>localhost</strong> sou Ã²dinatÃ¨ w, kit ou konekte sou <strong>telefÃ²n ou oswa an liy</strong> sou domÃ¨n piblik ou.
        </p>
      </div>
    </div>
  );
}

