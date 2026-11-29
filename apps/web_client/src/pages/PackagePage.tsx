import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { createPackageDelivery, type PackageDelivery } from '../lib/api'
import { getActiveDeliveryZones, validateCustomerLocation } from '../lib/coverage'
import { showToast } from '../lib/toast'

interface PackagePageProps {
  onGoHome: () => void
  onGoOrders: () => void
}

const PACKAGE_SIZES = [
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

const SERVICE_FEE = 50

export default function PackagePage({ onGoHome, onGoOrders }: PackagePageProps) {
  const { user, token } = useAuth()

  const [zonePrices, setZonePrices] = useState<Array<{ name: string; baseFee: number }>>([
    { name: 'Centre-Ville Okap', baseFee: 475 },
    { name: 'Haut du Cap', baseFee: 160 },
    { name: 'Vertières', baseFee: 160 },
    { name: 'Petite-Anse / Cité Lescot', baseFee: 220 },
    { name: 'Carénage / Moralès', baseFee: 160 },
  ])

  const [pickupZone, setPickupZone] = useState('Centre-Ville Okap')
  const [pickupAddress, setPickupAddress] = useState('')
  const [senderName, setSenderName] = useState(() =>
    user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : ''
  )
  const [senderPhone, setSenderPhone] = useState(() => user?.phoneNumber || '')

  const [dropoffZone, setDropoffZone] = useState('Centre-Ville Okap')
  const [dropoffAddress, setDropoffAddress] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')

  const [packageSize, setPackageSize] = useState('SMALL')
  const [description, setDescription] = useState('')
  const [weight, setWeight] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('CASH_ON_DELIVERY')
  const [notes, setNotes] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [createdPkg, setCreatedPkg] = useState<PackageDelivery | null>(null)

  useEffect(() => {
    let active = true
    async function loadZones() {
      try {
        const areas = await getActiveDeliveryZones()
        if (!active || !areas || areas.length === 0) return
        const resolved = await Promise.all(
          areas.map(async a => {
            const val = await validateCustomerLocation(a.name)
            return {
              name: a.name,
              baseFee: val.pricing?.baseFee ?? 475,
            }
          })
        )
        if (!active) return
        setZonePrices(resolved)
        const savedZone = typeof window !== 'undefined' ? localStorage.getItem('dlh_zone') : null
        if (savedZone) {
          const match = resolved.find(z =>
            z.name.toLowerCase().includes(savedZone.toLowerCase()) ||
            savedZone.toLowerCase().includes(z.name.toLowerCase())
          )
          if (match) {
            setPickupZone(match.name)
            setDropoffZone(match.name)
            return
          }
        }
        setPickupZone(resolved[0].name)
        setDropoffZone(resolved[0].name)
      } catch { /* fallback already loaded */ }
    }
    loadZones()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (user) {
      if (!senderName) setSenderName(`${user.firstName || ''} ${user.lastName || ''}`.trim())
      if (!senderPhone && user.phoneNumber) setSenderPhone(user.phoneNumber)
    }
  }, [user])

  const pickupFee = zonePrices.find(z => z.name === pickupZone)?.baseFee ?? 475
  const dropoffFee = zonePrices.find(z => z.name === dropoffZone)?.baseFee ?? 475
  const zoneFee = Math.max(pickupFee, dropoffFee)
  const sizeObj = PACKAGE_SIZES.find(s => s.code === packageSize) || PACKAGE_SIZES[0]
  const deliveryFee = zoneFee + sizeObj.surcharge
  const totalFee = deliveryFee + SERVICE_FEE

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pickupAddress.trim()) {
      showToast('Tanpri antre adrès kote livrè a ap pase pran pake a.', 'error')
      return
    }
    if (!senderPhone.trim()) {
      showToast('Nimewo telefòn ou obligatwa pou livrè a ka rele w.', 'error')
      return
    }
    if (!dropoffAddress.trim()) {
      showToast('Tanpri antre adrès destinasyon pake a.', 'error')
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

    setSubmitting(true)
    try {
      const pkg = await createPackageDelivery(
        {
          pickup_address: `${pickupZone} • ${pickupAddress.trim()}`,
          pickup_zone: pickupZone,
          pickup_contact_name: senderName.trim() || undefined,
          pickup_contact_phone: senderPhone.trim(),
          dropoff_address: `${dropoffZone} • ${dropoffAddress.trim()}`,
          dropoff_zone: dropoffZone,
          recipient_name: recipientName.trim() || undefined,
          recipient_phone: recipientPhone.trim(),
          package_size: packageSize,
          package_description: `${sizeObj.label} — ${description.trim()}`,
          estimated_weight: weight.trim() || undefined,
          delivery_fee: deliveryFee,
          service_fee: SERVICE_FEE,
          payment_method: paymentMethod,
          notes: notes.trim() || undefined,
        },
        token
      )
      setCreatedPkg(pkg)
      showToast('Demann pake ou a anrejistre avèk siksè!', 'success')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: any) {
      showToast(err?.message || 'Erè pandan kreyasyon pake a.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  if (createdPkg) {
    return (
      <div className="page" style={{ maxWidth: 640, margin: '24px auto', padding: '0 16px 64px' }}>
        <div style={{
          background: '#FFFFFF',
          borderRadius: 20,
          padding: 32,
          border: '1px solid #E2E8F0',
          boxShadow: '0 12px 35px rgba(15,23,42,0.08)',
          textAlign: 'center',
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: '#D1FAE5', color: '#059669',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 16px',
          }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} width={38} height={38}>
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 900, color: '#059669', margin: '0 0 8px' }}>
            Demann Pake Voye!
          </h1>
          <p style={{ color: '#64748B', fontSize: '0.9rem', margin: '0 0 22px' }}>
            Ekip nou an resevwa demann lan. Yon livrè ap pase chèche pake a epi al livre l nan Cap-Haïtien.
          </p>

          <div style={{
            background: '#FFF3EB',
            borderRadius: 14,
            padding: 18,
            textAlign: 'left',
            marginBottom: 24,
            border: '1px solid rgba(255,96,0,0.2)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Nimewo Pake</span>
              <span style={{ fontWeight: 900, color: '#FF6000', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                {createdPkg.order_number}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Ramasaj</span>
              <span style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.82rem' }}>{createdPkg.pickup_address}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#64748B', fontSize: '0.82rem' }}>Destinasyon</span>
              <span style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.82rem' }}>{createdPkg.dropoff_address}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid rgba(255,96,0,0.15)' }}>
              <span style={{ fontWeight: 800, color: '#0F172A', fontSize: '0.88rem' }}>Total Frè Kourye</span>
              <span style={{ fontWeight: 900, color: '#FF6000', fontSize: '1rem' }}>
                {Math.round(Number(createdPkg.delivery_fee || 0) + Number(createdPkg.service_fee ?? SERVICE_FEE)).toLocaleString('fr-HT')} HTG
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={onGoOrders}
              style={{
                background: '#FF6000', color: '#FFFFFF', border: 'none',
                borderRadius: 12, padding: '12px 22px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer',
              }}
            >
              Swivi Pake Mwen Yo →
            </button>
            <button
              onClick={() => { setCreatedPkg(null); setPickupAddress(''); setDropoffAddress(''); setDescription(''); setNotes('') }}
              style={{
                background: '#FFFFFF', color: '#0F172A', border: '1px solid #E2E8F0',
                borderRadius: 12, padding: '12px 18px', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
              }}
            >
              Voye yon Lòt Pake
            </button>
            <button
              onClick={onGoHome}
              style={{
                background: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0',
                borderRadius: 12, padding: '12px 18px', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
              }}
            >
              Tounen Akèy
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page" style={{ maxWidth: 820, margin: '0 auto', padding: '16px 16px 72px' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            onClick={onGoHome}
            aria-label="Tounen nan Akèy"
            style={{
              background: '#FFFFFF', borderRadius: 10, width: 40, height: 40,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '1px solid #E2E8F0', cursor: 'pointer', fontWeight: 800,
            }}
          >
            ←
          </button>
          <div>
            <h1 style={{ fontSize: '1.4rem', fontWeight: 900, margin: 0, color: '#0F172A' }}>
              Voye yon Pake · Sèvis Kourye
            </h1>
            <div style={{ fontSize: '0.82rem', color: '#64748B' }}>
              Livrè nou yo pase chèche pake a lakay ou epi al livre l nan Cap-Haïtien
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoOrders}
          style={{
            background: '#FFF3EB', color: '#FF6000', border: '1px solid rgba(255,96,0,0.3)',
            borderRadius: 10, padding: '8px 14px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer',
          }}
        >
          Wè Pake Mwen Yo
        </button>
      </div>

      {/* Hero banner */}
      <div style={{
        background: 'linear-gradient(135deg, #FF6000 0%, #FF8A00 100%)',
        borderRadius: 16,
        padding: '18px 22px',
        color: '#FFFFFF',
        marginBottom: 22,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12,
        boxShadow: '0 8px 24px rgba(255,96,0,0.25)',
      }}>
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.8px', textTransform: 'uppercase', opacity: 0.9 }}>
            NOUVO SÈVIS KOURYE DELIVERY LAKAY
          </div>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, marginTop: 4 }}>
            Nou pase chèche pake w nan 30-60 minit!
          </div>
          <div style={{ fontSize: '0.82rem', opacity: 0.92, marginTop: 2 }}>
            Dokiman, kolis, bwat, rad, aparèy — tout livre rapid ak sekirite nan Okap.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, fontSize: '0.75rem', fontWeight: 800 }}>
          <span style={{ background: 'rgba(255,255,255,0.2)', padding: '5px 10px', borderRadius: 20 }}>Swivi an dirèk</span>
          <span style={{ background: 'rgba(255,255,255,0.2)', padding: '5px 10px', borderRadius: 20 }}>Garanti 100%</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Pickup & Dropoff Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          {/* Section 1: Pickup */}
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 18, border: '1px solid #E2E8F0' }}>
            <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>
              1. Kote Pou Pran Pake a (Ramasaj)
            </h2>

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Zòn Ramasaj
            </label>
            <select
              value={pickupZone}
              onChange={e => setPickupZone(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontWeight: 600 }}
            >
              {zonePrices.map(z => (
                <option key={z.name} value={z.name}>{z.name} ({z.baseFee} HTG)</option>
              ))}
            </select>

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Adrès Egzak Ramasaj *
            </label>
            <textarea
              rows={2}
              required
              placeholder="Egz: Rue 15 A, Devan Kay Jòj, bò legliz la"
              value={pickupAddress}
              onChange={e => setPickupAddress(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontFamily: 'inherit' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Non Moun k ap Voye l
            </label>
            <input
              type="text"
              placeholder="Non ou"
              value={senderName}
              onChange={e => setSenderName(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Telefòn Pou Rele Lè Livrè Rive *
            </label>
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

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Zòn Destinasyon
            </label>
            <select
              value={dropoffZone}
              onChange={e => setDropoffZone(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontWeight: 600 }}
            >
              {zonePrices.map(z => (
                <option key={z.name} value={z.name}>{z.name} ({z.baseFee} HTG)</option>
              ))}
            </select>

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Adrès Egzak Destinasyon *
            </label>
            <textarea
              rows={2}
              required
              placeholder="Egz: Rue 24 B, Baryè Vèt, devan famasi a"
              value={dropoffAddress}
              onChange={e => setDropoffAddress(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem', fontFamily: 'inherit' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Non Destinatè (Moun k ap Resevwa l)
            </label>
            <input
              type="text"
              placeholder="Egz: Marie Joseph"
              value={recipientName}
              onChange={e => setRecipientName(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', marginBottom: 12, fontSize: '0.88rem' }}
            />

            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Telefòn Destinatè *
            </label>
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
          <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>
            3. Gwosè ak Kontni Pake a
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10, marginBottom: 14 }}>
            {PACKAGE_SIZES.map(sz => {
              const active = packageSize === sz.code
              return (
                <button
                  key={sz.code}
                  type="button"
                  onClick={() => setPackageSize(sz.code)}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: active ? '2px solid #FF6000' : '1px solid #E2E8F0',
                    background: active ? '#FFF3EB' : '#F8FAFC',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: '0.9rem', color: active ? '#FF6000' : '#0F172A' }}>{sz.label}</div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: 2 }}>{sz.desc}</div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: active ? '#FF6000' : '#334155', marginTop: 6 }}>
                    {sz.surcharge === 0 ? 'Tarif baz zòn' : `+${sz.surcharge} HTG`}
                  </div>
                </button>
              )
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                Sa ki nan pake a *
              </label>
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
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                Pwa estimasyon (opsyonèl)
              </label>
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
            <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#0F172A' }}>
              4. Metòd Peman & Nòt
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              {PAYMENT_METHODS.map(pm => {
                const active = paymentMethod === pm.id
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: active ? '2px solid #FF6000' : '1px solid #E2E8F0',
                      background: active ? '#FFF3EB' : '#FFFFFF',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: '0.86rem', color: active ? '#FF6000' : '#0F172A' }}>{pm.label}</div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{pm.sub}</div>
                  </button>
                )
              })}
            </div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              Nòt espesyal pou livrè a (opsyonèl)
            </label>
            <textarea
              rows={2}
              placeholder="Egz: Rele mwen 10 minit anvan ou rive..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: '0.88rem', fontFamily: 'inherit' }}
            />
          </div>

          <div style={{
            background: '#FFF3EB',
            borderRadius: 16,
            padding: 18,
            border: '1px solid rgba(255,96,0,0.3)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#FF6000' }}>
                Rezime Tarif Kourye
              </h2>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 6, color: '#475569' }}>
                <span>Zòn ({pickupZone} → {dropoffZone})</span>
                <strong style={{ color: '#0F172A' }}>{zoneFee} HTG</strong>
              </div>
              {sizeObj.surcharge > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 6, color: '#475569' }}>
                  <span>Sipleman ({sizeObj.label})</span>
                  <strong style={{ color: '#0F172A' }}>+{sizeObj.surcharge} HTG</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 10, color: '#475569' }}>
                <span>Frè sèvis platfòm</span>
                <strong style={{ color: '#0F172A' }}>{SERVICE_FEE} HTG</strong>
              </div>
              <div style={{ height: 1, background: 'rgba(255,96,0,0.2)', margin: '10px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <span style={{ fontWeight: 900, color: '#0F172A' }}>TOTAL POU PEYE</span>
                <span style={{ fontWeight: 900, fontSize: '1.35rem', color: '#FF6000' }}>
                  {totalFee.toLocaleString('fr-HT')} HTG
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-submit"
              style={{
                width: '100%',
                height: 50,
                background: '#FF6000',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 12,
                fontWeight: 900,
                fontSize: '0.95rem',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              {submitting ? 'Ap voye demann lan...' : 'Voye Livrè Vin Chèche Pake a →'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
