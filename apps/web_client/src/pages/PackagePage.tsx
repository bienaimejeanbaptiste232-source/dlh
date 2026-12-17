import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { createPackageDelivery, type PackageDelivery } from '../lib/api'
import { generatePackagePin, parsePackageNotes, serializePackageNotes, type PackagePayer } from '../lib/packageMeta'
import { PaymentLogo } from '../components/PaymentLogo'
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

  const [pickupZone, setPickupZone] = useState('Sant Vil')
  const [showPickupZones, setShowPickupZones] = useState(false)
  const [pickupStreet, setPickupStreet] = useState('')
  const [pickupStreetSearch, setPickupStreetSearch] = useState('')
  const [showPickupStreets, setShowPickupStreets] = useState(false)
  const [pickupAddress, setPickupAddress] = useState('')

  const [senderName, setSenderName] = useState(() =>
    user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : ''
  )
  const [senderPhone, setSenderPhone] = useState(() => user?.phoneNumber || '')

  const [dropoffZone, setDropoffZone] = useState('Sant Vil')
  const [showDropoffZones, setShowDropoffZones] = useState(false)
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
  const [pickupTimeMode, setPickupTimeMode] = useState<'NOW' | 'SCHEDULED'>('NOW')
  const [pickupScheduleDay, setPickupScheduleDay] = useState<'Jodi a' | 'Demen'>('Jodi a')
  const [pickupScheduleHour, setPickupScheduleHour] = useState('14:00')
  const [notes, setNotes] = useState('')
  const [showExtras, setShowExtras] = useState(false)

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
          if (data.payerRole) setPayerRole(data.payerRole)
          if (data.pickupTimeMode) setPickupTimeMode(data.pickupTimeMode)
          if (data.pickupScheduleDay) setPickupScheduleDay(data.pickupScheduleDay)
          if (data.pickupScheduleHour) setPickupScheduleHour(data.pickupScheduleHour)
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
    if (pickupStreet && dropoffStreet) {
      const overrides = pricingConfig?.distance_overrides || {}
      const k1 = `${pickupStreet}|${dropoffStreet}`
      const k2 = `${dropoffStreet}|${pickupStreet}`
      if (typeof overrides[k1] === 'number') return overrides[k1]
      if (typeof overrides[k2] === 'number') return overrides[k2]
    }
    // Zone-to-Zone distance override (egz: Kafou Lacho <-> Fort St-Michel = 1 km)
    const zDist = pricingConfig?.zone_route_distances || {}
    const zk1 = `${pickupZone}|${dropoffZone}`
    const zk2 = `${dropoffZone}|${pickupZone}`
    if (typeof zDist[zk1] === 'number') return zDist[zk1]
    if (typeof zDist[zk2] === 'number') return zDist[zk2]

    if (!pickupStreet || !dropoffStreet) return null
    const pEntry = zoneStreets[pickupZone]?.streets?.find(s => s.name === pickupStreet)
    const dEntry = zoneStreets[dropoffZone]?.streets?.find(s => s.name === dropoffStreet)
    if (!pEntry || !dEntry) return null
    return haversineKm(pEntry.lat, pEntry.lng, dEntry.lat, dEntry.lng)
  })()

  const customRoutePrice: number | null = (() => {
    if (pickupStreet && dropoffStreet) {
      const custom = pricingConfig?.custom_route_prices
      if (custom) {
        const k1 = `${pickupStreet}|${dropoffStreet}`
        const k2 = `${dropoffStreet}|${pickupStreet}`
        if (typeof custom[k1] === 'number') return custom[k1]
        if (typeof custom[k2] === 'number') return custom[k2]
      }
    }
    // Zone-to-Zone price override (egz: Kafou Lacho <-> Fort St-Michel = 200 HTG)
    const zPrices = pricingConfig?.zone_route_prices
    if (zPrices) {
      const zk1 = `${pickupZone}|${dropoffZone}`
      const zk2 = `${dropoffZone}|${pickupZone}`
      if (typeof zPrices[zk1] === 'number') return zPrices[zk1]
      if (typeof zPrices[zk2] === 'number') return zPrices[zk2]
    }
    return null
  })()

  const isSameZone = pickupZone === dropoffZone
  const minFee = (pricingConfig as (PackagePricingConfig & { min_delivery_fee_htg?: number }) | null)?.min_delivery_fee_htg ?? 150

  const effectiveBaseFee = (() => {
    if (customRoutePrice !== null) return customRoutePrice
    if (pricingMode === 'per_km') {
      if (distanceKm !== null) return Math.max(minFee, Math.round(distanceKm * perKmRate))
      return isSameZone ? Math.max(minFee, Math.round(zoneFee * 0.65)) : zoneFee
    }
    if ((pricingMode as string) === 'zone_plus_km') {
      const base = isSameZone ? Math.max(minFee, Math.round(zoneFee * 0.65)) : zoneFee
      return base + (distanceKm !== null ? Math.round(distanceKm * perKmRate) : 0)
    }
    // zone_flat (amelyore: menm zòn pi abòdab, chanje zòn ajoute km anplis > 2km)
    if (isSameZone) {
      if (distanceKm !== null) {
        return Math.max(minFee, Math.min(zoneFee, Math.round(minFee + distanceKm * perKmRate)))
      }
      return Math.max(minFee, Math.round(zoneFee * 0.65))
    }
    const extraKm = distanceKm !== null && distanceKm > 2 ? Math.round((distanceKm - 2) * perKmRate) : 0
    return zoneFee + extraKm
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
        packageSize, description, weight, paymentMethod, payerRole,
        pickupTimeMode, pickupScheduleDay, pickupScheduleHour, notes,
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

    const effectivePickupTime =
      pickupTimeMode === 'NOW'
        ? 'Kounye a (30-60 min)'
        : `${pickupScheduleDay} a ${pickupScheduleHour}`

    setSubmitting(true)
    try {
      const pin = generatePackagePin()
      const serializedNotes = serializePackageNotes({
        clientNotes: notes.trim(),
        pin,
        payer: payerRole,
        pickupTime: effectivePickupTime,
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
      <div style={{ position: 'relative', marginBottom: 14 }}>
        <label className="pkg-label">
          {isPickup ? 'Ri / Katye Ramasaj' : 'Ri / Katye Destinasyon'}
        </label>
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            className="pkg-input"
            placeholder="Chèche yon ri oswa katye..."
            value={street || search}
            onFocus={() => { setStreet(''); setShow(true) }}
            onChange={e => { setSearch(e.target.value); setStreet(''); setShow(true) }}
            onBlur={() => setTimeout(() => setShow(false), 180)}
            style={{ paddingLeft: 36 }}
          />
          <svg
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth={2} width={16} height={16}
          >
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        {show && filtered.length > 0 && (
          <ul className="pkg-dropdown">
            {filtered.map(s => (
              <li
                key={s.name}
                onMouseDown={() => { setStreet(s.name); setSearch(s.name); setShow(false) }}
                className="pkg-dropdown-item"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="#FF6000" strokeWidth={2} width={14} height={14} style={{ flexShrink: 0 }}>
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
                </svg>
                <span>{s.name}</span>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Dat & Lè</span>
              <span style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.82rem' }}>
                {new Date(createdPkg.created_at || Date.now()).toLocaleString('fr-FR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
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
            {meta.pickupTime && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Lè Ramasaj</span>
                <span style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.82rem' }}>{meta.pickupTime}</span>
              </div>
            )}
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
    <div className="page pkg-page">
      <style>{`
        .pkg-page {
          max-width: 1060px;
          margin: 0 auto;
          padding: 24px 16px 80px;
          color: #0F172A;
        }
        .pkg-card {
          background: #FFFFFF;
          border: 1px solid #E2E8F0;
          border-radius: 12px;
          padding: 20px;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
        }
        .pkg-section-head {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 16px;
          padding-bottom: 12px;
          border-bottom: 1px solid #F1F5F9;
        }
        .pkg-step-badge {
          width: 24px;
          height: 24px;
          border-radius: 7px;
          font-size: 0.76rem;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .pkg-section-title {
          font-size: 0.96rem;
          font-weight: 700;
          margin: 0;
          color: #0F172A;
        }
        .pkg-label {
          display: block;
          font-size: 0.78rem;
          font-weight: 600;
          color: #475569;
          margin-bottom: 6px;
        }
        .pkg-input {
          width: 100%;
          height: 42px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1px solid #CBD5E1;
          font-size: 0.86rem;
          color: #0F172A;
          background: #FFFFFF;
          box-sizing: border-box;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .pkg-input:focus {
          outline: none;
          border-color: #FF6000;
          box-shadow: 0 0 0 3px rgba(255, 96, 0, 0.12);
        }
        .pkg-textarea {
          width: 100%;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid #CBD5E1;
          font-size: 0.86rem;
          font-family: inherit;
          color: #0F172A;
          background: #FFFFFF;
          box-sizing: border-box;
          resize: vertical;
        }
        .pkg-textarea:focus {
          outline: none;
          border-color: #FF6000;
          box-shadow: 0 0 0 3px rgba(255, 96, 0, 0.12);
        }
        .pkg-dropdown {
          position: absolute;
          left: 0;
          right: 0;
          top: calc(100% + 4px);
          z-index: 40;
          background: #FFFFFF;
          border: 1px solid #CBD5E1;
          border-radius: 10px;
          max-height: 200px;
          overflow-y: auto;
          margin: 0;
          padding: 4px;
          list-style: none;
          box-shadow: 0 10px 24px rgba(15, 23, 42, 0.1);
        }
        .pkg-dropdown-item {
          padding: 8px 10px;
          cursor: pointer;
          border-radius: 7px;
          font-size: 0.84rem;
          font-weight: 600;
          color: #0F172A;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
        }
        .pkg-dropdown-item:hover {
          background: #F8FAFC;
        }
        .pkg-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.75fr) minmax(300px, 1fr);
          gap: 20px;
          align-items: start;
        }
        .pkg-route-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          align-items: stretch;
        }
        .pkg-two-col {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .pkg-desc-grid {
          display: grid;
          grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
          gap: 12px;
        }
        .pkg-size-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 16px;
        }
        @media (max-width: 720px) {
          .pkg-size-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        .pkg-pay-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 16px;
        }
        .pkg-summary {
          position: sticky;
          top: 84px;
        }
        @media (max-width: 900px) {
          .pkg-layout {
            grid-template-columns: 1fr;
          }
          .pkg-summary {
            position: static;
          }
        }
        @media (max-width: 640px) {
          .pkg-page {
            padding: 16px 12px 72px;
          }
          .pkg-card {
            padding: 16px;
          }
          .pkg-route-grid,
          .pkg-pay-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 500px) {
          .pkg-two-col,
          .pkg-desc-grid,
          .pkg-size-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* Clean Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Tounen nan Akèy"
            style={{
              background: '#FFFFFF',
              borderRadius: 10,
              width: 40,
              height: 40,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid #CBD5E1',
              cursor: 'pointer',
              fontWeight: 700,
              color: '#0F172A',
            }}
          >
            ←
          </button>
          <div>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 700, margin: 0, color: '#0F172A', letterSpacing: '-0.01em' }}>
              Voye yon Pake
            </h1>
            <div style={{ fontSize: '0.82rem', color: '#64748B', marginTop: 2 }}>
              Ramasaj ak livrezon nan Cap-Haïtien &bull; 30–60 minit
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoOrders}
          style={{
            height: 40,
            background: '#FFFFFF',
            color: '#0F172A',
            border: '1px solid #CBD5E1',
            borderRadius: 10,
            padding: '0 14px',
            fontSize: '0.82rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Pake Mwen Yo
        </button>
      </div>

      {/* Auth notice — shown when NOT logged in */}
      {!user && (
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 16px', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth={2} width={17} height={17}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
          <span style={{ color: '#334155', fontSize: '0.84rem', flex: 1 }}>
            Konekte pou finalize demann lan. Ou ka ranpli fòm nan anvan.
          </span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('dlh:navigate', { detail: { page: 'auth', returnTo: 'package' } }))}
            style={{ background: '#0F172A', color: '#FFFFFF', border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
          >
            Konekte
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="pkg-layout">
        {/* Left Column: Form Steps */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Pickup & Dropoff Grid */}
          <div className="pkg-route-grid">
            {/* Section 1: Pickup */}
            <div className="pkg-card" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="pkg-section-head">
                <span className="pkg-step-badge" style={{ background: '#FFF7ED', color: '#FF6000', border: '1px solid #FDBA74' }}>1</span>
                <h2 className="pkg-section-title">Ramasaj (Ekspeditè)</h2>
              </div>

              <label className="pkg-label">
                Komin / Zòn Ramasaj
              </label>
              <div style={{ position: 'relative', marginBottom: 14 }}>
                <input
                  type="text"
                  className="pkg-input"
                  value={pickupZone}
                  placeholder="Ekri komin oswa katye w..."
                  onFocus={() => setShowPickupZones(true)}
                  onBlur={() => setTimeout(() => setShowPickupZones(false), 180)}
                  onChange={e => {
                    setPickupZone(e.target.value)
                    setPickupStreet('')
                    setPickupStreetSearch('')
                    setShowPickupZones(true)
                  }}
                  style={{ fontWeight: 600 }}
                />
                {showPickupZones && (() => {
                  const q = pickupZone.trim().toLowerCase()
                  const matches = zonePrices.filter(z => !q || z.name.toLowerCase().includes(q))
                  if (matches.length === 0) return null
                  return (
                    <ul className="pkg-dropdown">
                      {matches.map(z => (
                        <li
                          key={z.name}
                          onMouseDown={() => {
                            setPickupZone(z.name)
                            setPickupStreet('')
                            setPickupStreetSearch('')
                            setShowPickupZones(false)
                          }}
                          className="pkg-dropdown-item"
                          style={{ background: z.name === pickupZone ? '#FFF7ED' : 'transparent', color: z.name === pickupZone ? '#EA580C' : '#0F172A' }}
                        >
                          <span>{z.name}</span>
                        </li>
                      ))}
                    </ul>
                  )
                })()}
              </div>

              {/* Zone comparison quick routes from pickupZone */}
              {(() => {
                const zPrices = pricingConfig?.zone_route_prices || {}
                const zDists = pricingConfig?.zone_route_distances || {}
                const keys = Array.from(new Set([...Object.keys(zPrices), ...Object.keys(zDists)]))
                const pairs = keys
                  .map(k => {
                    const [a, b] = k.split('|')
                    if (!a || !b) return null
                    if (a.toLowerCase() === pickupZone.trim().toLowerCase()) return { key: k, other: b }
                    if (b.toLowerCase() === pickupZone.trim().toLowerCase()) return { key: k, other: a }
                    return null
                  })
                  .filter(Boolean) as Array<{ key: string; other: string }>
                if (pairs.length === 0) return null
                return (
                  <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#475569', marginBottom: 6 }}>
                      Trajè rapid soti {pickupZone}:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {pairs.map(p => {
                        const km = zDists[p.key]
                        const pr = zPrices[p.key]
                        const active = dropoffZone.toLowerCase() === p.other.toLowerCase()
                        return (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => {
                              setDropoffZone(p.other)
                              setDropoffStreet('')
                              setDropoffStreetSearch('')
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 8,
                              border: active ? '1px solid #FF6000' : '1px solid #CBD5E1',
                              background: active ? '#FFF7ED' : '#FFFFFF',
                              color: active ? '#EA580C' : '#0F172A',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            → {p.other}
                            {km !== undefined ? ` (${km} km)` : ''}
                            {pr !== undefined ? ` • ${pr} HTG` : ''}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}

              {renderStreetSelector(pickupZone, pickupStreet, setPickupStreet, pickupStreetSearch, setPickupStreetSearch, showPickupStreets, setShowPickupStreets, true)}

              <div style={{ marginBottom: 14 }}>
                <label className="pkg-label">Detay adrès (opsyonèl)</label>
                <input
                  type="text"
                  className="pkg-input"
                  placeholder="Nimewo kay oswa pwen repè..."
                  value={pickupAddress}
                  onChange={e => setPickupAddress(e.target.value)}
                />
              </div>

              <div className="pkg-two-col" style={{ marginTop: 'auto' }}>
                <div>
                  <label className="pkg-label">Non Ekspeditè</label>
                  <input
                    type="text"
                    className="pkg-input"
                    placeholder="Non ou"
                    value={senderName}
                    onChange={e => setSenderName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="pkg-label">Telefòn *</label>
                  <input
                    type="tel"
                    className="pkg-input"
                    required
                    placeholder="+509..."
                    value={senderPhone}
                    onChange={e => setSenderPhone(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Dropoff */}
            <div className="pkg-card" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="pkg-section-head">
                <span className="pkg-step-badge" style={{ background: '#F1F5F9', color: '#0F172A', border: '1px solid #CBD5E1' }}>2</span>
                <h2 className="pkg-section-title">Destinasyon (Destinatè)</h2>
              </div>

              <label className="pkg-label">
                Komin / Zòn Destinasyon
              </label>
              <div style={{ position: 'relative', marginBottom: 14 }}>
                <input
                  type="text"
                  className="pkg-input"
                  value={dropoffZone}
                  placeholder="Ekri komin oswa katye destinasyon an..."
                  onFocus={() => setShowDropoffZones(true)}
                  onBlur={() => setTimeout(() => setShowDropoffZones(false), 180)}
                  onChange={e => {
                    setDropoffZone(e.target.value)
                    setDropoffStreet('')
                    setDropoffStreetSearch('')
                    setShowDropoffZones(true)
                  }}
                  style={{ fontWeight: 600 }}
                />
                {showDropoffZones && (() => {
                  const q = dropoffZone.trim().toLowerCase()
                  const matches = zonePrices.filter(z => !q || z.name.toLowerCase().includes(q))
                  if (matches.length === 0) return null
                  return (
                    <ul className="pkg-dropdown">
                      {matches.map(z => {
                        const zk1 = `${pickupZone}|${z.name}`
                        const zk2 = `${z.name}|${pickupZone}`
                        const pKm = pricingConfig?.zone_route_distances?.[zk1] ?? pricingConfig?.zone_route_distances?.[zk2]
                        const pPr = pricingConfig?.zone_route_prices?.[zk1] ?? pricingConfig?.zone_route_prices?.[zk2]
                        return (
                          <li
                            key={z.name}
                            onMouseDown={() => {
                              setDropoffZone(z.name)
                              setDropoffStreet('')
                              setDropoffStreetSearch('')
                              setShowDropoffZones(false)
                            }}
                            className="pkg-dropdown-item"
                            style={{ background: z.name === dropoffZone ? '#FFF7ED' : 'transparent', color: z.name === dropoffZone ? '#EA580C' : '#0F172A' }}
                          >
                            <span>{z.name}</span>
                            {(pKm !== undefined || pPr !== undefined) && (
                              <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 500 }}>
                                {pKm !== undefined ? `${pKm} km` : ''}{pKm !== undefined && pPr !== undefined ? ' • ' : ''}{pPr !== undefined ? `${pPr} HTG` : ''}
                              </span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )
                })()}
              </div>

              {renderStreetSelector(dropoffZone, dropoffStreet, setDropoffStreet, dropoffStreetSearch, setDropoffStreetSearch, showDropoffStreets, setShowDropoffStreets, false)}

              <div style={{ marginBottom: 14 }}>
                <label className="pkg-label">Detay adrès (opsyonèl)</label>
                <input
                  type="text"
                  className="pkg-input"
                  placeholder="Nimewo kay oswa pwen repè..."
                  value={dropoffAddress}
                  onChange={e => setDropoffAddress(e.target.value)}
                />
              </div>

              <div className="pkg-two-col" style={{ marginTop: 'auto' }}>
                <div>
                  <label className="pkg-label">Non Destinatè</label>
                  <input
                    type="text"
                    className="pkg-input"
                    placeholder="Marie Joseph"
                    value={recipientName}
                    onChange={e => setRecipientName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="pkg-label">Telefòn *</label>
                  <input
                    type="tel"
                    className="pkg-input"
                    required
                    placeholder="+509..."
                    value={recipientPhone}
                    onChange={e => setRecipientPhone(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Package Size & Info */}
          <div className="pkg-card">
            <div className="pkg-section-head">
              <span className="pkg-step-badge" style={{ background: '#F1F5F9', color: '#0F172A', border: '1px solid #CBD5E1' }}>3</span>
              <h2 className="pkg-section-title">Gwosè ak Kontni Pake a</h2>
            </div>

            <div className="pkg-size-grid">
              {DEFAULT_SIZES.map(sz => {
                const active = packageSize === sz.code
                const dynSurcharge = pricingConfig?.size_surcharges?.[sz.code] ?? sz.surcharge
                return (
                  <button
                    key={sz.code}
                    type="button"
                    onClick={() => setPackageSize(sz.code)}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 10,
                      border: active ? '2px solid #FF6000' : '1px solid #E2E8F0',
                      background: active ? '#FFF7ED' : '#FFFFFF',
                      cursor: 'pointer',
                      transition: 'border-color 0.15s ease, background 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0F172A' }}>{sz.label}</span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 700, color: active ? '#EA580C' : '#475569', fontVariantNumeric: 'tabular-nums' }}>
                        {dynSurcharge === 0 ? 'Baz' : `+${dynSurcharge} HTG`}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 4 }}>{sz.desc}</div>
                  </button>
                )
              })}
            </div>

            <div>
              <label className="pkg-label">Sa ki nan pake a *</label>
              <input
                type="text"
                className="pkg-input"
                required
                placeholder="Egz: Dokiman enpòtan, bwat soulye..."
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </div>
          </div>

          {/* Section 4: Schedule, Payer, Payment & Notes */}
          <div className="pkg-card">
            <div className="pkg-section-head">
              <span className="pkg-step-badge" style={{ background: '#F1F5F9', color: '#0F172A', border: '1px solid #CBD5E1' }}>4</span>
              <h2 className="pkg-section-title">Lè Ramasaj, Peman & Nòt</h2>
            </div>

            <div className="pkg-two-col" style={{ marginBottom: 16 }}>
              <div>
                <label className="pkg-label">Kilè livrè a dwe pase?</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: '#F1F5F9', padding: 4, borderRadius: 10 }}>
                  <button
                    type="button"
                    onClick={() => setPickupTimeMode('NOW')}
                    style={{
                      textAlign: 'center',
                      padding: '8px 8px',
                      borderRadius: 8,
                      border: 'none',
                      background: pickupTimeMode === 'NOW' ? '#FFFFFF' : 'transparent',
                      boxShadow: pickupTimeMode === 'NOW' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.81rem', color: '#0F172A' }}>Kounye a</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>30–60 minit</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickupTimeMode('SCHEDULED')}
                    style={{
                      textAlign: 'center',
                      padding: '8px 8px',
                      borderRadius: 8,
                      border: 'none',
                      background: pickupTimeMode === 'SCHEDULED' ? '#FFFFFF' : 'transparent',
                      boxShadow: pickupTimeMode === 'SCHEDULED' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.81rem', color: '#0F172A' }}>Chwazi Lè</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Pwograme</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="pkg-label">Ki moun k ap peye?</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: '#F1F5F9', padding: 4, borderRadius: 10 }}>
                  <button
                    type="button"
                    onClick={() => setPayerRole('SENDER')}
                    style={{
                      textAlign: 'center',
                      padding: '8px 8px',
                      borderRadius: 8,
                      border: 'none',
                      background: payerRole === 'SENDER' ? '#FFFFFF' : 'transparent',
                      boxShadow: payerRole === 'SENDER' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.81rem', color: '#0F172A' }}>Ekspeditè</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Lè l pran l</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayerRole('RECEIVER')}
                    style={{
                      textAlign: 'center',
                      padding: '8px 8px',
                      borderRadius: 8,
                      border: 'none',
                      background: payerRole === 'RECEIVER' ? '#FFFFFF' : 'transparent',
                      boxShadow: payerRole === 'RECEIVER' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.81rem', color: '#0F172A' }}>Destinatè</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Lè l rive</div>
                  </button>
                </div>
              </div>
            </div>

            {pickupTimeMode === 'SCHEDULED' && (
              <div className="pkg-two-col" style={{ marginBottom: 16 }}>
                <div>
                  <label className="pkg-label">Jou ramasaj</label>
                  <select
                    value={pickupScheduleDay}
                    onChange={e => setPickupScheduleDay(e.target.value as 'Jodi a' | 'Demen')}
                    className="pkg-input"
                    style={{ fontWeight: 600 }}
                  >
                    <option value="Jodi a">Jodi a</option>
                    <option value="Demen">Demen</option>
                  </select>
                </div>
                <div>
                  <label className="pkg-label">Lè ramasaj</label>
                  <input
                    type="time"
                    value={pickupScheduleHour}
                    onChange={e => setPickupScheduleHour(e.target.value)}
                    className="pkg-input"
                    style={{ fontWeight: 600 }}
                  />
                </div>
              </div>
            )}

            <label className="pkg-label">Metòd Peman</label>
            <div className="pkg-pay-grid">
              {PAYMENT_METHODS.map(pm => {
                const active = paymentMethod === pm.id
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: 10,
                      border: active ? '2px solid #FF6000' : '1px solid #E2E8F0',
                      background: active ? '#FFF7ED' : '#FFFFFF',
                      cursor: 'pointer',
                      transition: 'border-color 0.15s ease, background 0.15s ease',
                    }}
                  >
                    <PaymentLogo method={pm.id} size={32} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.83rem', color: '#0F172A' }}>{pm.label}</div>
                      <div style={{ fontSize: '0.71rem', color: '#64748B', marginTop: 2, lineHeight: 1.3 }}>{pm.sub}</div>
                    </div>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowExtras(v => !v)}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 0',
                color: '#FF6000',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span>{showExtras ? '− Kache pwa ak nòt' : '+ Ajoute pwa oswa nòt pou livrè a (opsyonèl)'}</span>
            </button>

            {showExtras && (
              <div className="pkg-desc-grid" style={{ marginTop: 12 }}>
                <div>
                  <label className="pkg-label">Nòt pou livrè a (opsyonèl)</label>
                  <input
                    type="text"
                    className="pkg-input"
                    placeholder="Egz: Rele mwen 10 minit anvan ou rive..."
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                  />
                </div>
                <div>
                  <label className="pkg-label">Pwa (opsyonèl)</label>
                  <input
                    type="text"
                    className="pkg-input"
                    placeholder="Egz: 2 kg"
                    value={weight}
                    onChange={e => setWeight(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Column: Live Route & Fare Summary */}
        <div className="pkg-card pkg-summary">
          <div className="pkg-section-head">
            <h2 className="pkg-section-title">Rezime Livrezon</h2>
          </div>

          {/* Route preview */}
          <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 14px', marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#FF6000', marginTop: 4, flexShrink: 0 }} />
              <div style={{ fontSize: '0.82rem', lineHeight: 1.35 }}>
                <div style={{ fontSize: '0.71rem', color: '#64748B', fontWeight: 600 }}>Ramasaj</div>
                <div style={{ fontWeight: 600, color: '#0F172A' }}>{pickupZone}{pickupStreet ? ` • ${pickupStreet}` : ''}</div>
              </div>
            </div>
            <div style={{ width: 1, height: 14, background: '#CBD5E1', marginLeft: 4, marginTop: 2, marginBottom: 2 }} />
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#0F172A', marginTop: 4, flexShrink: 0 }} />
              <div style={{ fontSize: '0.82rem', lineHeight: 1.35 }}>
                <div style={{ fontSize: '0.71rem', color: '#64748B', fontWeight: 600 }}>Destinasyon</div>
                <div style={{ fontWeight: 600, color: '#0F172A' }}>{dropoffZone}{dropoffStreet ? ` • ${dropoffStreet}` : ''}</div>
              </div>
            </div>
          </div>

          {/* Itemized breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem', color: '#475569' }}>
              <span>Lè ramasaj</span>
              <strong style={{ color: '#0F172A' }}>
                {pickupTimeMode === 'NOW' ? 'Kounye a (30-60 min)' : `${pickupScheduleDay} a ${pickupScheduleHour}`}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem', color: '#475569' }}>
              <span>
                {customRoutePrice !== null
                  ? 'Tarif trajè espesyal'
                  : distanceKm !== null && (pricingMode === 'per_km' || (pricingMode as string) === 'zone_plus_km')
                    ? `Distans (${distanceKm.toFixed(2)} km)`
                    : 'Tarif baz zòn'}
              </span>
              <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{effectiveBaseFee} HTG</strong>
            </div>
            {distanceKm !== null && pricingMode === 'zone_flat' && customRoutePrice === null && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.79rem', color: '#64748B' }}>
                <span>Distans estime</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{distanceKm.toFixed(2)} km</span>
              </div>
            )}
            {sizeSurcharge > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem', color: '#475569' }}>
                <span>Sipleman ({sizeLabel})</span>
                <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>+{sizeSurcharge} HTG</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem', color: '#475569' }}>
              <span>Frè sèvis platfòm</span>
              <strong style={{ color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{serviceFee} HTG</strong>
            </div>
          </div>

          <div style={{ height: 1, background: '#E2E8F0', margin: '12px 0 14px' }} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 16 }}>
            <div>
              <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.92rem' }}>Total pou Peye</div>
              <div style={{ fontSize: '0.73rem', color: '#64748B', marginTop: 2 }}>
                {payerRole === 'RECEIVER' ? 'Destinatè a ap peye' : 'Ekspeditè a ap peye'}
              </div>
            </div>
            <span style={{ fontWeight: 700, fontSize: '1.35rem', color: '#FF6000', fontVariantNumeric: 'tabular-nums' }}>
              {totalFee.toLocaleString('fr-HT')} HTG
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: '100%',
              height: 46,
              background: '#FF6000',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 10,
              fontWeight: 700,
              fontSize: '0.92rem',
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? 'Ap voye demann lan...' : 'Konfime & Voye Livrè'}
          </button>

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.75rem', color: '#64748B' }}>
            <div>&bull; Kòd PIN sekirite 4 chif jenere otomatikman</div>
            <div>&bull; Lyen swivi an dirèk pou pataje san kont</div>
            <div>&bull; Livrè verifye nan tout Cap-Haïtien</div>
          </div>
        </div>
      </form>
    </div>
  )
}
