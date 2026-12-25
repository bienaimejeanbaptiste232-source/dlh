'use client';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  IconDashboard,
  IconLiveMap,
  IconOrders,
  IconDrivers,
  IconMerchants,
  IconCustomers,
  IconFinance,
  IconTransactions,
  IconWallets,
  IconPayouts,
  IconZones,
  IconPricing,
  IconSettings,
  IconX,
} from './Icons';

const NAV_ITEMS = [
  {
    section: 'Vue d\'ensemble',
    items: [
      { href: '/dashboard', Icon: IconDashboard, label: 'Tableau de bord' },
      { href: '/dashboard/live-map', Icon: IconLiveMap, label: 'Carte en direct', badge: 'LIVE' },
    ],
  },
  {
    section: 'OpÃ©rations',
    items: [
      { href: '/dashboard/dispatch', Icon: IconOrders, label: 'Centre Dispatch' },
      { href: '/dashboard/orders', Icon: IconOrders, label: 'Commandes' },
      { href: '/dashboard/packages', Icon: IconOrders, label: 'Colis & Coursiers' },
      { href: '/dashboard/drivers', Icon: IconDrivers, label: 'Livreurs' },
      { href: '/dashboard/merchants', Icon: IconMerchants, label: 'Restaurants & Boutiques' },
      { href: '/dashboard/customers', Icon: IconCustomers, label: 'Clients' },
    ],
  },
  {
    section: 'Finance & TrÃ©sorerie',
    items: [
      { href: '/dashboard/finance', Icon: IconFinance, label: 'Vue FinanciÃ¨re' },
      { href: '/dashboard/finance/transactions', Icon: IconTransactions, label: 'Transactions' },
      { href: '/dashboard/finance/wallets', Icon: IconWallets, label: 'Portefeuilles' },
      { href: '/dashboard/finance/payouts', Icon: IconPayouts, label: 'Retraits' },
    ],
  },
  {
    section: 'Configuration',
    items: [
      { href: '/dashboard/coverage', Icon: IconZones, label: 'KouvÃ¨ti & ZÃ²n Ayiti' },
      { href: '/dashboard/dispatchers', Icon: IconCustomers, label: 'Ekip Dispatchers' },
      { href: '/dashboard/zones', Icon: IconZones, label: 'Zones de livraison (Lokal)' },
      { href: '/dashboard/pricing', Icon: IconPricing, label: 'Tarification' },
      { href: '/dashboard/settings/packages', Icon: IconPricing, label: 'Tarifs Colis & Rues' },
      { href: '/dashboard/settings', Icon: IconSettings, label: 'ParamÃ¨tres & Sekirite' },
      { href: '/dashboard/settings/content', Icon: IconSettings, label: 'Kontni & Mesaj PlatfÃ²m' },
    ],
  },
];

const DISPATCHER_NAV_ITEMS = [
  {
    section: 'Operasyon Dispatch',
    items: [
      { href: '/dashboard/dispatch', Icon: IconOrders, label: 'Centre Dispatch', badge: 'LIVE' },
      { href: '/dashboard/live-map', Icon: IconLiveMap, label: 'Carte en direct', badge: 'LIVE' },
      { href: '/dashboard/orders', Icon: IconOrders, label: 'Commandes' },
      { href: '/dashboard/packages', Icon: IconOrders, label: 'Colis & Coursiers', badge: 'NOUVO' },
      { href: '/dashboard/drivers', Icon: IconDrivers, label: 'Livreurs Flotte' },
    ],
  },
];

const FINANCE_ALLOWED_HREFS = new Set([
  '/dashboard',
  '/dashboard/orders',
  '/dashboard/packages',
  '/dashboard/finance',
  '/dashboard/finance/transactions',
  '/dashboard/finance/wallets',
  '/dashboard/finance/payouts',
]);

const EXACT_MATCH_HREFS = new Set([
  '/dashboard',
  '/dashboard/finance',
  '/dashboard/settings',
]);

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function Sidebar({ isOpen = false, onClose, collapsed = false, onToggleCollapse }: SidebarProps) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  function handleLogout() {
    logout();
    router.push('/login');
  }

  const initials = user
    ? `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase()
    : 'A';

  const isDispatcher = user?.role === 'DISPATCHER';
  const isFinance = user?.role === 'FINANCE';
  const navSections = isDispatcher
    ? DISPATCHER_NAV_ITEMS
    : isFinance
      ? NAV_ITEMS.map((section) => ({
          ...section,
          items: section.items.filter((item) => FINANCE_ALLOWED_HREFS.has(item.href)),
        })).filter((section) => section.items.length > 0)
      : NAV_ITEMS;

  const roleLabel: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    ADMIN: 'Administrateur',
    FINANCE: 'Ã‰quipe Finance',
    DISPATCHER: 'OperatÃ¨ Dispatch',
  };

  return (
    <aside className={`sidebar ${isOpen ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-logo" style={{ justifyContent: collapsed ? 'center' : 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="/logo.png"
            alt="Delivery Lakay"
            style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 6, background: '#FFFFFF', padding: '1px 2px', flexShrink: 0 }}
          />
          {!collapsed && (
            <div className="sidebar-logo-text">
              <h1>Delivery Lakay</h1>
              <span style={{ color: isDispatcher ? '#4F46E5' : 'var(--text-muted)' }}>
                {isDispatcher ? 'DISPATCH CONSOLE' : 'ADMIN CONSOLE'}
              </span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="sidebar-collapse-btn"
              title={collapsed ? 'Ouvri meni an' : 'Pliye meni an'}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: 7,
                background: 'var(--surface-3)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {collapsed ? '»' : '«'}
            </button>
          )}

          {onClose && (
          <button
            onClick={onClose}
            className="sidebar-close-btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 32,
              height: 32,
              borderRadius: 8,
              background: 'var(--surface-3)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
            title="Fermer le menu"
          >
            <IconX size={16} />
          </button>
        )}
        </div>
      </div>

      <nav className="sidebar-nav">
        {navSections.map((section) => (
          <div key={section.section}>
            {!collapsed && <div className="nav-section-label">{section.section}</div>}
            {section.items.map((item) => {
              const isActive =
                pathname === item.href ||
                (!EXACT_MATCH_HREFS.has(item.href) && pathname.startsWith(item.href + '/'));
              const { Icon } = item;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => onClose?.()}
                  title={item.label}
                  className={`nav-item ${isActive ? 'active' : ''}`}
                  style={collapsed ? { justifyContent: 'center', padding: '10px 8px' } : undefined}
                >
                  <span className="nav-item-icon">
                    <Icon size={18} color={isActive ? '#4F46E5' : '#475569'} />
                  </span>
                  {!collapsed && <span>{item.label}</span>}
                  {!collapsed && (item as any).badge && (
                    <span
                      className="nav-badge"
                      style={{
                        background: 'rgba(16,185,129,0.16)',
                        color: '#10B981',
                        border: '1px solid rgba(16,185,129,0.3)',
                        fontSize: 9,
                        letterSpacing: 0.6,
                        fontWeight: 800,
                        padding: '2px 7px',
                      }}
                    >
                      â— {(item as any).badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-user">
        <div className="sidebar-user-card">
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div className="sidebar-user-avatar">{initials}</div>
            <div
              style={{
                position: 'absolute',
                bottom: -1,
                right: -1,
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: '#10B981',
                border: '2px solid #FFFFFF',
              }}
            />
          </div>
          {!collapsed && (
            <div className="sidebar-user-info">
              <div className="name">{user?.firstName} {user?.lastName}</div>
              <div className="role">{(user?.role && roleLabel[user.role]) || user?.role || 'Admin'}</div>
            </div>
          )}
          <button
            onClick={handleLogout}
            title="DÃ©connexion"
            style={{
              color: 'var(--text-muted)',
              fontSize: 16,
              padding: '6px 8px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              background: 'var(--surface-3)',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = '#4F46E5';
              e.currentTarget.style.borderColor = 'rgba(79, 70, 229, 0.4)';
              e.currentTarget.style.background = 'rgba(79, 70, 229, 0.08)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.borderColor = 'var(--border-subtle)';
              e.currentTarget.style.background = 'var(--surface-3)';
            }}
          >
            ðŸšª
          </button>
        </div>
      </div>
    </aside>
  );
}
