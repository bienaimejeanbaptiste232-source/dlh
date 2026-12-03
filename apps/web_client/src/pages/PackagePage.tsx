import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { createPackageDelivery, type PackageDelivery } from '../lib/api'
import { generatePackagePin, parsePackageNotes, serializePackageNotes, type PackagePayer } from '../lib/packageMeta'
import {
  getActiveDeliveryZones,
  validateCustomerLocation,
  getPackagePricingConfig,
  getPackageZoneStreets,
  haversineKm,
  type PackagePricingConfig,
  type ZoneStreetData,
} from '../lib/coverage'
import { showToast } from '../lib/toast'

interface PackagePageProps {
  onGoHome: () => void
  onGoOrders: () => void
}

const DEFAULT_SIZES = [
  { code: 'SMALL', label: 'Ti Pake', desc: 'Dokiman, envelòp, kle, ti bwat', surcharge: 0 },
  { code: 'MEDIUM', label: 'Pake Mwayen', desc: 'Rad, soulye, liv, sàk', surcharge: 75 },
  { code: 'FRAGILE', label: 'Objè Frajil', desc: 'Vè, telefòn, elektronik, flè', surcharge: 150 },
  { code: 'LARGE', label: 'Gwo Pake / Kès', desc: 'Aparèy, gwo bwat, machandiz', surcharge: 225 },
]

const PAYMENT_METHODS = [
  { id: 'CASH_ON_DELIVERY', label: 'Kach nan men livrè a', sub: 'Peye lè livrè a pase pran oswa livre pake a' },
  { id: 'MONCASH', label: 'MonCash (Digicel)', sub: 'Peye ak MonCash lè kourye a konfime' },
  { id: 'NATCASH', label: 'Natcash (Natcom)', sub: 'Peye ak Natcash' },
]

const DEFAULT_SERVICE_FEE = 50

export default function PackagePage({ onGoHome, onGoOrders }: PackagePageProps) {
  const { user, token } = useAuth()

  // ─── Pricing config from admin ─────────────────────────────
  const [pricingConfig, setPricingConfig] = useState<PackagePricingConfig | null>(null)
  const [zoneStreets, setZoneStreets] = useState<Record<string, ZoneStreetData>>({})

  const [zonePrices, setZonePrices] = useState<Array<{ name: string; baseFee: number }>>([
    { name: 'Centre-Ville Okap', baseFee: 475 },
    { name: 'Haut du Cap', baseFee: 160 },
    { name: 'Vertières', baseFee: 160 },
    { name: 'Petite-Anse / Cité Lescot', baseFee: 220 },
    { name: 'Carénage / Moralès', baseFee: 160 },
  ])

  const [pickupZone, setPickupZone] = useState('Centre-Ville Okap')
  const [pickupStreet, setPickupStreet] = useState('')
  const [pickupStreetSearch, setPickupStreetSearch] = useState('')
  const [showPickupStreets, setShowPickupStreets] = useState(false)
  const [pickupAddress, setPickupAddress] = useState('')

  const [senderName, setSenderName] = useState(() =>
    user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : ''
  )
  const [senderPhone, setSenderPhone] = useState(() => user?.phoneNumber || '')

  const [dropoffZone, setDropoffZone] = useState('Centre-Ville Okap')
  const [dropoffStreet, setDropoffStreet] = useState('')
  const [dropoffStreetSearch, setDropoffStreetSearch] = useState('')
  const [showDropoffStreets, setShowDropoffStreets] = useState(false)
  const [dropoffAddress, setDropoffAddress] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')

  const [packageSize, setPackageSize] = useState('SMALL')
  const [description, setDescription] = useState('')
  const [weight, setWeight] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('CASH_ON_DELIVERY')
  const [payerRole, setPayerRole] = useState<PackagePayer>('SENDER')
  const [notes, setNotes] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [createdPkg, setCreatedPkg] = useState<PackageDelivery | null>(null)

  // ─── Load dynamic zones + pricing + streets ─────────────────
  useEffect(() => {
    let active = true

    // Load admin-configurable pricing
    getPackagePricingConfig().then(config => {
      if (!active) return
      setPricingConfig(config)
      const fees = config.zone_base_fees
      if (fees && Object.keys(fees).length > 0) {
        const zones = Object.entries(fees).map(([name, baseFee]) => ({ name, baseFee: baseFee as number }))
        setZonePrices(zones)
        setPickupZone(zones[0].name)
        setDropoffZone(zones[0].name)
      }
    }).catch(() => {})

    // Load street data
    getPackageZoneStreets().then(streets => {
      if (active) setZoneStreets(streets)
    }).catch(() => {})

    // Also load from delivery zones as fallback
    async function loadZones() {
      try {
        const areas = await getActiveDeliveryZones()
        if (!active || !areas || areas.length === 0) return
        const resolved = await Promise.all(
          areas.map(async a => {
            const val = await validateCustomerLocation(a.name)
            return { name: a.name, baseFee: val.pricing?.baseFee ?? 475 }
          })
        )
        if (!active) return
        // Only update if pricingConfig didn't already set zone prices
        setZonePrices(prev => prev.length <= 2 ? resolved : prev)
      } catch { /* fallback already loaded */ }
    }
    loadZones()

    return () => { active = false }
  }, [])

  // Pre-fill sender from user
  useEffect(() => {
    if (user) {
      if (!senderName) setSenderName(`${user.firstName || ''} ${user.lastName || ''}`.trim())
      if (!senderPhone && user.phoneNumber) setSenderPhone(user.phoneNumber)
    }
  }, [user])

  // ─── Restore pending package after login ─────────────────────
  const prevUserRef = useRef<typeof user>(user)
  useEffect(() => {
    const wasNull = prevUserRef.current === null
    prevUserRef.current = user
    if (user && wasNull) {
      const pending = sessionStorage.getItem('dlh_pending_package')
      if (pending) {
        try {
          const data = JSON.parse(pending)
          sessionStorage.removeItem('dlh_pending_package')
          if (data.pickupZone) setPickupZone(data.pickupZone)
          if (data.pickupStreet) { setPickupStreet(data.pickupStreet); setPickupStreetSearch(data.pickupStreet) }
          if (data.pickupAddress) setPickupAddress(data.pickupAddress)
          if (data.senderName) setSenderName(data.senderName)
          if (data.senderPhone) setSenderPhone(data.senderPhone)
          if (data.dropoffZone) setDropoffZone(data.dropoffZone)
          if (data.dropoffStreet) { setDropoffStreet(data.dropoffStreet); setDropoffStreetSearch(data.dropoffStreet) }
          if (data.dropoffAddress) setDropoffAddress(data.dropoffAddress)
          if (data.recipientName) setRecipientName(data.recipientName)
          if (data.recipientPhone) setRecipientPhone(data.recipientPhone)
          if (data.packageSize) setPackageSize(data.packageSize)
          if (data.description) setDescription(data.description)
          if (data.weight) setWeight(data.weight)
          if (data.paymentMethod) setPaymentMethod(data.paymentMethod)
          if (data.notes) setNotes(data.notes)
        } catch {}
      }
    }
  }, [user])

  // ─── Pricing calculations ─────────────────────────────────────
  const serviceFee = pricingConfig?.service_fee_htg ?? DEFAULT_SERVICE_FEE
  const pickupFee = zonePrices.find(z => z.name === pickupZone)?.baseFee ?? 475
  const dropoffFee = zonePrices.find(z => z.name === dropoffZone)?.baseFee ?? 475
  const zoneFee = Math.max(pickupFee, dropoffFee)
  const pricingMode = pricingConfig?.pricing_mode ?? 'zone_flat'
  const perKmRate = pricingConfig?.per_km_rate_htg ?? 25

  const distanceKm: number | null = (() => {
    if (!pickupStreet || !dropoffStreet) return null
    const overrides = pricingConfig?.distance_overrides || {}
    const k1 = `${pickupStreet}|${dropoffStreet}`
    const k2 = `${dropoffStreet}|${pickupStreet}`
    if (typeof overrides[k1] === 'number') return overrides[k1]
    if (typeof overrides[k2] === 'number') return overrides[k2]
    const pEntry = zoneStreets[pickupZone]?.streets?.find(s => s.name === pickupStreet)
    const dEntry = zoneStreets[dropoffZone]?.streets?.find(s => s.name === dropoffStreet)
    if (!pEntry || !dEntry) return null
    return haversineKm(pEntry.lat, pEntry.lng, dEntry.lat, dEntry.lng)
  })()

  const customRoutePrice: number | null = (() => {
    if (!pickupStreet || !dropoffStreet) return null
    const custom = (pricingConfig as (PackagePricingConfig & { custom_route_prices?: Record<string, number> }) | null)?.custom_route_prices
    if (!custom) return null
    const k1 = `${pickupStreet}|${dropoffStreet}`
    const k2 = `${dropoffStreet}|${pickupStreet}`
    if (typeof custom[k1] === 'number') return custom[k1]
    if (typeof custom[k2] === 'number') return custom[k2]
    return null
  })()

  const effectiveBaseFee = (() => {
    if (customRoutePrice !== null) return customRoutePrice
    if (pricingMode === 'per_km' && distanceKm !== null) {
      const minFee = (pricingConfig as (PackagePricingConfig & { min_delivery_fee_htg?: number }) | null)?.min_delivery_fee_htg ?? 100
      return Math.max(minFee, Math.round(distanceKm * perKmRate))
    }
    if ((pricingMode as string) === 'zone_plus_km' && distanceKm !== null) {
      return zoneFee + Math.round(distanceKm * perKmRate)
    }
    return zoneFee
  })()

  const sizeSurcharge = pricingConfig?.size_surcharges?.[packageSize] ?? DEFAULT_SIZES.find(s => s.code === packageSize)?.surcharge ?? 0
  const sizeLabel = DEFAULT_SIZES.find(s => s.code === packageSize)?.label ?? packageSize
  const deliveryFee = effectiveBaseFee + sizeSurcharge
  const totalFee = deliveryFee + serviceFee

  // ─── Submit ───────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // ─── Auth Gate ────────────────────────────────────────────
    if (!user) {
      sessionStorage.setItem('dlh_pending_package', JSON.stringify({
        pickupZone, pickupStreet, pickupAddress,
        senderName, senderPhone,
        dropoffZone, dropoffStreet, dropoffAddress,
        recipientName, recipientPhone,
        packageSize, description, weight, paymentMethod, notes,
      }))
      showToast('Tanpri konekte oswa enskri anvan ou ka voye yon pake.', 'info')
      window.dispatchEvent(new CustomEvent('dlh:navigate', { detail: { page: 'auth', returnTo: 'package' } }))
      return
    }

    if (!senderPhone.trim()) {
      showToast('Nimewo telefòn ou obligatwa pou livrè a ka rele w.', 'error')
      return
    }
    if (!recipientPhone.trim()) {
      showToast('Nimewo telefòn destinatè a obligatwa.', 'error')
      return
    }
    if (!description.trim()) {
      showToast('Tanpri dekri kisa ki nan pake a.', 'error')
      return
    }

    const pickupFull = [pickupZone, pickupStreet, pickupAddress].filter(Boolean).join(' • ')
    const dropoffFull = [dropoffZone, dropoffStreet, dropoffAddress].filter(Boolean).join(' • ')

    if (!pickupStreet && !pickupAddress.trim()) {
      showToast('Tanpri antre ri oswa adrès kote livrè a ap pase pran pake a.', 'error')
      return
    }
    if (!dropoffStreet && !dropoffAddress.trim()) {
      showToast('Tanpri antre ri oswa adrès destinasyon pake a.', 'error')
      return
    }

    setSubmitting(true)
    try {
      const pin = generatePackagePin()
      const serializedNotes = serializePackageNotes({
        clientNotes: notes.trim(),
        pin,
        payer: payerRole,
        history: [{ status: 'PENDING', at: new Date().toISOString() }],
      })

      const pkg = await createPackageDelivery(
        {
          pickup_address: pickupFull,
          pickup_zone: pickupZone,
          pickup_contact_name: senderName.trim() || undefined,
          pickup_contact_phone: senderPhone.trim(),
          dropoff_address: dropoffFull,
          dropoff_zone: dropoffZone,
          recipient_name: recipientName.trim() || undefined,
          recipient_phone: recipientPhone.trim(),
          package_size: packageSize,
          package_description: `${sizeLabel} — ${description.trim()}`,
          estimated_weight: weight.trim() || undefined,
          delivery_fee: deliveryFee,
          service_fee: serviceFee,
          payment_method: paymentMethod,
          notes: serializedNotes,
        },
        token
      )
      setCreatedPkg(pkg)
      showToast('Demann pake ou a anrejistre avèk siksè!', 'success')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erè pandan kreyasyon pake a.'
      showToast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  // ─── Street autocomplete helper ───────────────────────────────
  const renderStreetSelector = (
    zone: string,
    street: string,
    setStreet: (s: string) => void,
    search: string,
    setSearch: (s: string) => void,
    show: boolean,
    setShow: (b: boolean) => void,
    isPickup: boolean
  ) => {
    const zoneData = zoneStreets[zone]
    const streetList = zoneData?.streets ?? []
    if (streetList.length === 0) return null
    const filtered = streetList.filter(s =>
      s.name.toLowerCase().includes(search.toLowerCase())
    )
    return (
      <div style={{ position: 'relative', marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
          {isPickup ? 'Ri / Katye Ramasaj' : 'Ri / Katye Destinasyon'}
        </label>
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            placeholder="Chèche yon ri oswa katye..."
            value={street || search}
            onFocus={() => { setStreet(''); setShow(true) }}
            onChange={e => { setSearch(e.target.value); setStreet(''); setShow(true) }}
            onBlur={() => setTimeout(() => setShow(false), 180)}
            style={{
              width: '100%', padding: '10px 12px 10px 36px',
              borderRadius: 10, border: '1px solid #CBD5E1',
              fontSize: '0.88rem', boxSizing: 'border-box',
            }}
          />
          <svg style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth={2} width={16} height={16}>
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        {show && filtered.length > 0 && (
          <ul style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200,
            background: 'white', border: '1px solid #E2E8F0', borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)', maxHeight: 200, overflowY: 'auto',
            listStyle: 'none', margin: 0, padding: 4,
          }}>
            {filtered.map(s => (
              <li key={s.name}
                onMouseDown={() => { setStreet(s.name); setSearch(s.name); setShow(false) }}
                style={{ padding: '8px 12px', cursor: 'pointer', borderRadius: 6, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: 6 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#F1F5F9')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="#FF6000" strokeWidth={2} width={13} height={13}>
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
                </svg>
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  // ─── Success screen ───────────────────────────────────────────
  if (createdPkg) {
    const meta = parsePackageNotes(createdPkg.notes)
    const totalAmount = Math.round(Number(createdPkg.delivery_fee || 0) + Number(createdPkg.service_fee ?? DEFAULT_SERVICE_FEE))
    const trackUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/track/${createdPkg.order_number}`
      : `/track/${createdPkg.order_number}`
    const shareMsg = `Bonjou! Men nimewo kòmand Delivery Lakay ou a: #${createdPkg.order_number}.${meta.pin ? `\nKòd PIN sekirite: ${meta.pin}` : ''}\nOu ka swiv livrezon an dirèkteman (san kont) sou: ${trackUrl}`

    return (
      <div className="page" style={{ maxWidth: 580, margin: '28px auto', padding: '0 16px 64px' }}>
        <div style={{
          background: '#FFFFFF',
          borderRadius: 12,
          padding: 28,
          border: '1px solid #E2E8F0',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 10,
              background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#059669',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} width={20} height={20}><polyline points="20 6 9 17 4 12" /></svg>
            </div>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>Demann Pake Anrejistre</h1>
              <p style={{ color: '#64748B', fontSize: '0.84rem', margin: '2px 0 0' }}>
                Yon livrè ap pase pran pake a epi livre l nan Cap-Haïtien.
              </p>
            </div>
          </div>

          <div style={{ background: '#F8FAFC', borderRadius: 10, padding: 16, marginBottom: 18, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Nimewo Pake</span>
              <span style={{ fontWeight: 700, color: '#0F172A', fontFamily: 'monospace', fontSize: '0.92rem' }}>#{createdPkg.order_number}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem', flexShrink: 0 }}>Ramasaj</span>
              <span style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.82rem', textAlign: 'right' }}>{createdPkg.pickup_address}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem', flexShrink: 0 }}>Destinasyon</span>
              <span style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.82rem', textAlign: 'right' }}>{createdPkg.dropoff_address}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Ki Moun k ap Peye</span>
              <span style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.82rem' }}>
                {meta.payer === 'RECEIVER' ? 'Destinatè a (lè pake a rive)' : 'Ekspeditè a (lè livrè a pran l)'}
              </span>
            </div>
            {meta.pin && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#FFFFFF',
                border: '1px solid #CBD5E1',
                borderRadius: 8,
                padding: '8px 12px',
                marginBottom: 8,
              }}>
                <span style={{ color: '#334155', fontSize: '0.82rem', fontWeight: 600 }}>
                  Kòd PIN Sekirite (pou destinatè a)
                </span>
                <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '1.05rem', color: '#0F172A', letterSpacing: 2 }}>
                  {meta.pin}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <span style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.88rem' }}>Total Frè Kourye</span>
              <span style={{ fontWeight: 700, color: '#0F172A', fontSize: '1rem', fontVariantNumeric: 'tabular-nums' }}>
                {totalAmount.toLocaleString('fr-HT')} HTG
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(shareMsg)
                showToast('Mesaj ak nimewo kòmand lan kopye!', 'success')
              }}
              style={{ flex: 1, minWidth: 160, background: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: 8, padding: '10px 14px', fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer' }}
            >
              Kopye Mesaj & Nimewo
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareMsg)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ flex: 1, minWidth: 160, background: '#059669', color: '#FFFFFF', borderRadius: 8, padding: '10px 14px', fontWeight: 600, fontSize: '0.84rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              Pataje sou WhatsApp
            </a>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={onGoOrders} style={{ flex: 1, background: '#0F172A', color: '#FFFFFF', border: 'none', borderRadius: 8, padding: '11px 16px', fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer' }}>
              Swiv Pake Mwen Yo
            </button>
            <button
              onClick={() => { setCreatedPkg(null); setPickupAddress(''); setPickupStreet(''); setPickupStreetSearch(''); setDropoffAddress(''); setDropoffStreet(''); setDropoffStreetSearch(''); setDescription(''); setNotes('') }}
              style={{ background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1', borderRadius: 8, padding: '11px 14px', fontWeight: 600, fontSize: '0.86rem', cursor: 'pointer' }}
            >
              Voye yon Lòt
            </button>
            <button onClick={onGoHome} style={{ background: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0', borderRadius: 8, padding: '11px 14px', fontWeight: 600, fontSize: '0.86rem', cursor: 'pointer' }}>
              Akèy
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page" style={{ maxWidth: 820, margin: '0 auto', padding: '16px 16px 72px' }}>
      {/* Clean Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button onClick={onGoHome} aria-label="Tounen nan Akèy" style={{ background: '#FFFFFF', borderRadius: 8, width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #E2E8F0', cursor: 'pointer', fontWeight: 700, color: '#0F172A' }}>←</button>
          <div>
            <h1 style={{ fontSize: '1.3rem', fontWeight: 700, margin: 0, color: '#0F172A' }}>Voye yon Pake</h1>
            <div style={{ fontSize: '0.82rem', color: '#64748B', marginTop: 2 }}>
              Ramasaj ak livrezon nan Cap-Haïtien (30–60 minit)
            </div>
          </div>
        </div>
        <button type="button" onClick={onGoOrders} style={{ background: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: 8, padding: '8px 14px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
          Pake Mwen Yo
        </button>
      </div>

      {/* Auth notice — shown when NOT logged in */}
      {!user && (
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 14px', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth={2} width={17} height={17}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
          <span style={{ color: '#334155', fontSize: '0.84rem', flex: 1 }}>
            Konekte pou finalize demann lan. Ou ka ranpli fòm nan anvan.
          </span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('dlh:navigate', { detail: { page: 'auth', returnTo: 'package' } }))}
            style={{ background: '#0F172A', color: '#FFFFFF', border: 'none', borderRadius: 7, padding: '6px 12px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
          >
            Konekte
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Pickup & Dropoff Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          {/* Section 1: Pickup */}
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 18, border: '1px solid #E2E8F0' }}>
            <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>
              1. Kote Pou Pran Pake a (Ramasaj)
            </h2>

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Zòn Ramasaj</label>
            <select
              value={pickupZone}
              onChange={e => { setPickupZone(e.target.value); setPickupStreet(''); setPickupStreetSearch('') }}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontWeight: 600 }}
            >
              {zonePrices.map(z => (
                <option key={z.name} value={z.name}>{z.name} ({z.baseFee} HTG)</option>
              ))}
            </select>

            {/* Street autocomplete for pickup */}
            {renderStreetSelector(pickupZone, pickupStreet, setPickupStreet, pickupStreetSearch, setPickupStreetSearch, showPickupStreets, setShowPickupStreets, true)}

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Detay adrès anplis (opsyonèl)</label>
            <textarea
              rows={2}
              placeholder="Egz: Devan Kay Jòj, bò legliz la, prè mache a..."
              value={pickupAddress}
              onChange={e => setPickupAddress(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontFamily: 'inherit' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Non Moun k ap Voye l</label>
            <input
              type="text"
              placeholder="Non ou"
              value={senderName}
              onChange={e => setSenderName(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Telefòn Pou Rele Lè Livrè Rive *</label>
            <input
              type="tel"
              required
              placeholder="Egz: +509 3864 2798"
              value={senderPhone}
              onChange={e => setSenderPhone(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: '0.88rem' }}
            />
          </div>

          {/* Section 2: Dropoff */}
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 18, border: '1px solid #E2E8F0' }}>
            <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>
              2. Kote Pou Livre Pake a (Destinasyon)
            </h2>

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Zòn Destinasyon</label>
            <select
              value={dropoffZone}
              onChange={e => { setDropoffZone(e.target.value); setDropoffStreet(''); setDropoffStreetSearch('') }}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontWeight: 600 }}
            >
              {zonePrices.map(z => (
                <option key={z.name} value={z.name}>{z.name} ({z.baseFee} HTG)</option>
              ))}
            </select>

            {/* Street autocomplete for dropoff */}
            {renderStreetSelector(dropoffZone, dropoffStreet, setDropoffStreet, dropoffStreetSearch, setDropoffStreetSearch, showDropoffStreets, setShowDropoffStreets, false)}

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Detay adrès anplis (opsyonèl)</label>
            <textarea
              rows={2}
              placeholder="Egz: Prè Legliz, Kay koulè ble, devan famasi a..."
              value={dropoffAddress}
              onChange={e => setDropoffAddress(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontFamily: 'inherit' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Non Destinatè (Moun k ap Resevwa l)</label>
            <input
              type="text"
              placeholder="Egz: Marie Joseph"
              value={recipientName}
              onChange={e => setRecipientName(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Telefòn Destinatè *</label>
            <input
              type="tel"
              required
              placeholder="Egz: +509 3344 5566"
              value={recipientPhone}
              onChange={e => setRecipientPhone(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: '0.88rem' }}
            />
          </div>
        </div>

        {/* Section 3: Package Size & Info */}
        <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 18, border: '1px solid #E2E8F0' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>3. Gwosè ak Kontni Pake a</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10, marginBottom: 14 }}>
            {DEFAULT_SIZES.map(sz => {
              const active = packageSize === sz.code
              const dynSurcharge = pricingConfig?.size_surcharges?.[sz.code] ?? sz.surcharge
              return (
                <button
                  key={sz.code}
                  type="button"
                  onClick={() => setPackageSize(sz.code)}
                  style={{ textAlign: 'left', padding: '12px 14px', borderRadius: 12, border: active ? '2px solid #FF6000' : '1px solid #E2E8F0', background: active ? '#FFF3EB' : '#F8FAFC', cursor: 'pointer' }}
                >
                  <div style={{ fontWeight: 800, fontSize: '0.9rem', color: active ? '#FF6000' : '#0F172A' }}>{sz.label}</div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 2 }}>{sz.desc}</div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: active ? '#FF6000' : '#334155', marginTop: 6 }}>
                    {dynSurcharge === 0 ? 'Tarif baz zòn' : `+${dynSurcharge} HTG`}
                  </div>
                </button>
              )
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Sa ki nan pake a *</label>
              <input
                type="text"
                required
                placeholder="Egz: Dokiman enpòtan, bwat soulye, sak rad..."
                value={description}
                onChange={e => setDescription(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: '0.88rem' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>Pwa estimasyon (opsyonèl)</label>
              <input
                type="text"
                placeholder="Egz: 2 kg"
                value={weight}
                onChange={e => setWeight(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: '0.88rem' }}
              />
            </div>
          </div>
        </div>

        {/* Section 4: Payment & Notes + Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 18, border: '1px solid #E2E8F0' }}>
            <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>4. Metòd Peman & Nòt</h2>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 6 }}>
              Ki moun k ap peye livrezon an?
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
              <button
                type="button"
                onClick={() => setPayerRole('SENDER')}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: payerRole === 'SENDER' ? '2px solid #0F172A' : '1px solid #E2E8F0',
                  background: payerRole === 'SENDER' ? '#F8FAFC' : '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0F172A' }}>Ekspeditè (Mwen)</div>
                <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Peye lè livrè a pran l</div>
              </button>
              <button
                type="button"
                onClick={() => setPayerRole('RECEIVER')}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: payerRole === 'RECEIVER' ? '2px solid #0F172A' : '1px solid #E2E8F0',
                  background: payerRole === 'RECEIVER' ? '#F8FAFC' : '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0F172A' }}>Destinatè a</div>
                <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Peye lè pake a rive</div>
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              {PAYMENT_METHODS.map(pm => {
                const active = paymentMethod === pm.id
                return (
                  <button key={pm.id} type="button" onClick={() => setPaymentMethod(pm.id)} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, border: active ? '2px solid #0F172A' : '1px solid #E2E8F0', background: active ? '#F8FAFC' : '#FFFFFF', cursor: 'pointer' }}>
                    <div style={{ fontWeight: 600, fontSize: '0.86rem', color: '#0F172A' }}>{pm.label}</div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{pm.sub}</div>
                  </button>
                )
              })}
            </div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>Nòt espesyal pou livrè a (opsyonèl)</label>
            <textarea
              rows={2}
              placeholder="Egz: Rele mwen 10 minit anvan ou rive..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: '0.88rem', fontFamily: 'inherit' }}
            />
          </div>

          <div style={{ background: '#FFFFFF', borderRadius: 12, padding: 18, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: '0 0 12px', color: '#0F172A' }}>Rezime Tarif Kourye</h2>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 6, color: '#475569' }}>
                <span>
                  {customRoutePrice !== null
                    ? `Tarif espesyal (${pickupStreet} → ${dropoffStreet})`
                    : distanceKm !== null && (pricingMode === 'per_km' || (pricingMode as string) === 'zone_plus_km')
                      ? `Distans (${distanceKm.toFixed(2)} km)`
                      : `Zòn (${pickupZone} → ${dropoffZone})`}
                </span>
                <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{effectiveBaseFee} HTG</strong>
              </div>
              {distanceKm !== null && pricingMode === 'zone_flat' && customRoutePrice === null && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 6, color: '#64748B' }}>
                  <span>Distans estime ({pickupStreet} → {dropoffStreet})</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{distanceKm.toFixed(2)} km</span>
                </div>
              )}
              {sizeSurcharge > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 6, color: '#475569' }}>
                  <span>Sipleman ({sizeLabel})</span>
                  <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>+{sizeSurcharge} HTG</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 10, color: '#475569' }}>
                <span>Frè sèvis platfòm</span>
                <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{serviceFee} HTG</strong>
              </div>
              <div style={{ height: 1, background: '#E2E8F0', margin: '10px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <span style={{ fontWeight: 700, color: '#0F172A' }}>Total pou Peye</span>
                <span style={{ fontWeight: 700, fontSize: '1.25rem', color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{totalFee.toLocaleString('fr-HT')} HTG</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{ width: '100%', height: 46, background: '#0F172A', color: '#FFFFFF', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: '0.92rem', cursor: submitting ? 'not-allowed' : 'pointer', opacity: submitting ? 0.7 : 1 }}
            >
              {submitting ? 'Ap voye demann lan...' : 'Konfime & Voye Livrè'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
