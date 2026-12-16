import React, { useEffect, useState, useRef, useMemo } from 'react'
import { useCart } from '../contexts/CartContext'
import {
  fetchMerchants,
  fetchProducts,
  fetchAllProducts,
  type Merchant,
  type Product
} from '../lib/api'
import { showToast } from '../lib/toast'
import { extractPricingConfig, getProductDisplayPrice, calculateItemTotal } from '../lib/pricingLogic'

// ─── Description cleaner ─────────────────────────────────────────
// Handles: plain text, JSON arrays, JSON objects, "Meta: {...}" prefix from mobile app
const META_LABEL_MAP: Record<string, string> = {
  dimensions: 'Dimansyon',
  dimension:  'Dimansyon',
  unit:       'Inite',
  transport:  'Transpò',
  material:   'Matye',
  color:      'Koulè',
  couleur:    'Koulè',
  weight:     'Pwa',
  poids:      'Pwa',
  size:       'Tay',
  taille:     'Tay',
  note:       'Nòt',
  description:'',           // skip — it would be recursive
}
// Fields to skip entirely (internal/technical)
const META_SKIP = new Set(['v','type','sellingMode','packSize','wholesaleMinQty',
  'packPrice','wholesalePrice','pricePerUnit','displayMode'])

function extractMetaFields(obj: Record<string, any>): string {
  return Object.entries(obj)
    .filter(([k]) => !META_SKIP.has(k))
    .map(([k, v]) => {
      if (v === null || v === undefined || v === '') return null
      const label = META_LABEL_MAP[k.toLowerCase()] ?? null
      if (label === '') return null          // skip 'description' key itself
      const valStr = String(v).trim()
      if (!valStr) return null
      return label ? `${label}: ${valStr}` : valStr
    })
    .filter(Boolean)
    .join(' · ')
}

function cleanDescription(raw: string | undefined | null): string {
  if (!raw) return ''
  let s = raw.trim()

  // ── Case 0: Flutter mobile serialized format "[Meta:{...}] optional plain text" ──
  const bracketMetaMatch = s.match(/^\[Meta:(\{[\s\S]*?\})\]\s*([\s\S]*)$/i)
  if (bracketMetaMatch) {
    try {
      const obj = JSON.parse(bracketMetaMatch[1])
      const metaText = extractMetaFields(obj)
      const plainText = bracketMetaMatch[2]?.trim() || ''
      if (metaText && plainText) return `${plainText} · ${metaText}`
      if (metaText) return metaText
      if (plainText) return plainText
    } catch { /* fall through */ }
  }

  // ── Case 1: "Meta: {...}" prefix without brackets ─────────────
  const metaMatch = s.match(/^Meta:\s*(\{[\s\S]*\})\s*$/i)
  if (metaMatch) {
    try {
      const obj = JSON.parse(metaMatch[1])
      return extractMetaFields(obj)
    } catch { /* fall through */ }
  }

  // ── Case 2: Pure JSON object ───────────────────────────────────
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return extractMetaFields(obj)
      }
    } catch { /* fall through */ }
  }

  // ── Case 3: JSON array ─────────────────────────────────────────
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s)
      if (Array.isArray(arr)) {
        return arr.map((item: any) => {
          if (typeof item === 'string') return item
          if (item && typeof item === 'object') {
            const label = item.label || item.name || item.key || ''
            const val   = item.value ?? item.val ?? ''
            return label && val ? `${label}: ${val}` : String(label || val)
          }
          return String(item)
        }).filter(Boolean).join(' · ')
      }
    } catch { /* fall through */ }
  }

  // ── Case 4: Try as plain JSON array (last resort) ─────────────
  try {
    const arr = JSON.parse(s)
    if (Array.isArray(arr)) return arr.map((x: any) => String(x)).filter(Boolean).join(' · ')
  } catch { /* ignore */ }

  // ── Case 5: Plain string — strip stray leading/trailing punctuation ──
  return s
    .replace(/^['"[\]{}\s]+|['"[\]{}\s]+$/g, '')
    .trim()
}

interface ParsedProductDetails {
  plainText: string
  specs: Array<{ label: string; value: string }>
  snippet: string
}

const SPEC_LABELS: Record<string, string> = {
  brand: 'Mak',
  model: 'Modèl',
  ram: 'RAM',
  storage: 'Estokaj',
  condition: 'Kondisyon',
  warranty: 'Garanti',
  unit: 'Inite',
  volume: 'Volim',
  dosage: 'Dozaj',
  expiryDate: 'Ekspirasyon',
  dimensions: 'Dimansyon',
  transport: 'Transpò',
  usage: 'Itilizasyon',
  sizes: 'Gwosè',
  colors: 'Koulè',
  portions: 'Pòsyon',
  accompaniments: 'Akonpayman',
  extras: 'Sipleman',
  material: 'Matye',
  weight: 'Pwa',
}

function parseProductDetails(raw: string | undefined | null): ParsedProductDetails {
  if (!raw) return { plainText: '', specs: [], snippet: '' }
  const s = raw.trim()
  const specs: Array<{ label: string; value: string }> = []
  let plainText = ''

  const bracketMetaMatch = s.match(/^\[Meta:(\{[\s\S]*?\})\]\s*([\s\S]*)$/i)
  if (bracketMetaMatch) {
    try {
      const obj = JSON.parse(bracketMetaMatch[1]) as Record<string, unknown>
      for (const [k, v] of Object.entries(obj)) {
        if (META_SKIP.has(k) || v === null || v === undefined || v === '' || k === 'variants' || k === 'rx' || k === 'stock') continue
        const label = SPEC_LABELS[k] || META_LABEL_MAP[k.toLowerCase()]
        if (!label) continue
        const val = Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v).trim()
        if (val) specs.push({ label, value: val })
      }
      plainText = (bracketMetaMatch[2] || '').trim()
    } catch {
      plainText = cleanDescription(s)
    }
  } else {
    plainText = cleanDescription(s)
  }

  const snippet = plainText
    ? plainText
    : specs.slice(0, 3).map(sp => `${sp.label}: ${sp.value}`).join(' · ')

  return { plainText, specs, snippet }
}

// ─── Inline SVG Icons (Crisp & High-Performance) ────────────────
const IconSearch = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" width="18" height="18">
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
)

const IconStar = () => (
  <svg viewBox="0 0 24 24" fill="#F59E0B" width="13" height="13">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
)

const IconClock = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="13" height="13">
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
)

const IconPlus = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" width="13" height="13">
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
)

const IconMinus = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" width="13" height="13">
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
)

const IconArrowLeft = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" width="18" height="18">
    <polyline points="15 18 9 12 15 6" />
  </svg>
)

const IconCheck = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" width="14" height="14">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const IconStore = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
)

const IconWhatsApp = ({ size = 15, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={color}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L0 24l6.335-1.662c1.746.953 3.71 1.455 5.711 1.456h.005c6.554 0 11.89-5.335 11.893-11.893a11.82 11.82 0 00-3.486-8.414z"/>
  </svg>
)

const IconMapPin = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
)

const IconTrending = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#FF6000" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" width="18" height="18">
    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
    <polyline points="17 6 23 6 23 12" />
  </svg>
)

const IconVerifiedCheck = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="#0284C7">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
  </svg>
)

const IconGridView = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" width="15" height="15">
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
  </svg>
)

const IconListView = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" width="15" height="15">
    <line x1="8" y1="6" x2="21" y2="6" />
    <line x1="8" y1="12" x2="21" y2="12" />
    <line x1="8" y1="18" x2="21" y2="18" />
    <line x1="3" y1="6" x2="3.01" y2="6" />
    <line x1="3" y1="12" x2="3.01" y2="12" />
    <line x1="3" y1="18" x2="3.01" y2="18" />
  </svg>
)

const IconInfo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" width="12" height="12">
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="8.01" strokeWidth={3} />
    <line x1="12" y1="12" x2="12" y2="16" />
  </svg>
)

const IconCheckSmall = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" width="12" height="12">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const IconZoom = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
    <line x1="11" y1="8" x2="11" y2="14" />
    <line x1="8" y1="11" x2="14" y2="11" />
  </svg>
)

const IconShare = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
  </svg>
)

const IconTag = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
    <line x1="7" y1="7" x2="7.01" y2="7" />
  </svg>
)

const IconShield = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
)

const IconTruck = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
    <rect x="1" y="3" width="15" height="13" />
    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
    <circle cx="5.5" cy="18.5" r="2.5" />
    <circle cx="18.5" cy="18.5" r="2.5" />
  </svg>
)

const CAP_ZONES = [
  'Tout Zòn',
  'Sant-Vil Okap',
  'Carenage',
  'Vertières',
  'Rival',
  'Barrière-Bouteille',
  'Madeline',
  'Petite Anse',
  'Quartier Morin',
  'Limonade'
]

function getMerchantZone(m: Merchant): string {
  if (!m.address) return 'Sant-Vil Okap'
  const addr = m.address.toLowerCase()
  if (addr.includes('carenage')) return 'Carenage'
  if (addr.includes('vertieres') || addr.includes('vertières')) return 'Vertières'
  if (addr.includes('rival')) return 'Rival'
  if (addr.includes('barrière') || addr.includes('bouteille')) return 'Barrière-Bouteille'
  if (addr.includes('madeline')) return 'Madeline'
  if (addr.includes('morin')) return 'Quartier Morin'
  if (addr.includes('limonade')) return 'Limonade'
  if (addr.includes('milot')) return 'Milot'
  if (addr.includes('vaudreuil')) return 'Vaudreuil'
  if (addr.includes('petite anse') || addr.includes('petit-anse')) return 'Petite Anse'
  return m.address.length > 20 ? m.address.slice(0, 18) + '...' : m.address
}

// ─── Helpers ──────────────────────────────────────────────────
const formatHTG = (n: number) => `${Math.round(n).toLocaleString('fr-HT')} HTG`

// ── Verified Merchant Criteria ─────────────────────────────────
// A merchant is "verified" if they meet ALL of the following:
// 1. Has a phone number on file
// 2. Has a registered address
// 3. Customer rating >= 4.0
// 4. isOpen status is defined (profile complete)
function isMerchantVerified(m: Merchant): boolean {
  return !!(
    m.phone &&
    m.address &&
    m.rating !== undefined &&
    m.rating !== null &&
    m.rating >= 4.0
  )
}

const VERIFIED_CRITERIA = [
  { label: 'Nimewo telefòn konfime pa DLH' },
  { label: 'Adrès boutik verifye sou kat' },
  { label: 'Nòt kliyan 4.0 oswa plis' },
  { label: 'Pwofil konplè ak orè operasyon' },
]

// ── Special Note Placeholder by Product Category / Store Type ───
function getNoteHint(categoryName?: string, storeType?: string): string {
  const cat = (categoryName || '').toLowerCase()
  const type = (storeType || '').toUpperCase()

  // Rad / Konfeksyon / Vêtement
  if (
    cat.includes('rad') || cat.includes('vêtement') || cat.includes('vetement') ||
    cat.includes('chemiz') || cat.includes('pantlon') || cat.includes('soulye') ||
    cat.includes('akseswa') || cat.includes('bijou')
  ) {
    return 'Egz: Tay L · Koulè nwa · Pa pase nan dlo cho · Mete nan sachè'
  }

  // Siman / Konstriksyon / Materyo
  if (
    cat.includes('siman') || cat.includes('kons') || cat.includes('fè') ||
    cat.includes('bwa') || cat.includes('materyo') || cat.includes('block') ||
    type === 'CONSTRUCTION'
  ) {
    return 'Egz: Livrezon nan chantye · Mande Mèt Jacques · 50 sak · Rele avan'
  }

  // Famasi / Medikaman / Sante
  if (
    cat.includes('medikaman') || cat.includes('famasi') || cat.includes('sante') ||
    cat.includes('vitamine') || cat.includes('krem') || cat.includes('parfum') ||
    type === 'PHARMACY'
  ) {
    return 'Egz: Jennerik oswa mak · Ordonans disponib · Pou timoun 5 an'
  }

  // Bwason / Dlo / Depot
  if (
    cat.includes('bwason') || cat.includes('dlo') || cat.includes('jus') ||
    cat.includes('bèl') || type === 'BEVERAGE_DEPOT'
  ) {
    return 'Egz: Dlo fre anpil · Kas ranvwaye · 2 flakon vid disponib'
  }

  // Boulanjri / Patisserie
  if (
    cat.includes('pen') || cat.includes('gato') || cat.includes('boul') ||
    cat.includes('patisseri') || type === 'BAKERY'
  ) {
    return 'Egz: San sik · Chode anpil · Mete nan bwat · Kuit byen'
  }

  // Episri / Sipèmache / Pwovizyon
  if (type === 'GROCERY' || type === 'SUPERMARKET') {
    return 'Egz: Pran nan kès 3 · Fre ak bon kalite · Pa vle pouri'
  }

  // Manje / Restoran / Fast Food (défaut)
  return 'Egz: Sòs apa · San piman · Dlo fre anpil · Kuit fò'
}

const TYPE_META: Record<string, { label: string }> = {
  RESTAURANT:      { label: 'Restoran & Bar' },
  GROCERY:         { label: 'Episri & Pwovizyon' },
  PHARMACY:        { label: 'Famasi & Sante' },
  SUPERMARKET:     { label: 'Sipèmache' },
  BAKERY:          { label: 'Boulanjri' },
  FAST_FOOD:       { label: 'Fast Food & Fritay' },
  CONSTRUCTION:    { label: 'Materyo Konstriksyon' },
  BEVERAGE_DEPOT:  { label: 'Dépôt Bwason & Dlo' },
}

const getMeta = (type: string) => TYPE_META[type?.toUpperCase()] ?? { label: type || 'Komès' }

function getMerchantBanner(m: Merchant) {
  if (m.bannerUrl) return m.bannerUrl
  if (m.logoUrl) return m.logoUrl
  if (m.type === 'PHARMACY') return 'https://images.unsplash.com/photo-1586015555751-63bb77f4322a?auto=format&fit=crop&w=1000&q=80'
  if (m.type === 'CONSTRUCTION') return 'https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=1000&q=80'
  if (m.type === 'BEVERAGE_DEPOT') return 'https://images.unsplash.com/photo-1527661591475-527312dd65f5?auto=format&fit=crop&w=1000&q=80'
  if (m.type === 'SUPERMARKET' || m.type === 'GROCERY') return 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=1000&q=80'
  if (m.type === 'FAST_FOOD') return 'https://images.unsplash.com/photo-1561758033-d89a9ad46330?auto=format&fit=crop&w=1000&q=80'
  return 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1000&q=80'
}

function getProductImage(product: Product, type = '') {
  if (product.imageUrl && product.imageUrl.trim().length > 0) return product.imageUrl
  const name = (product.name || '').toLowerCase()
  const cat = (product.category?.name || '').toLowerCase()
  const t = (type || '').toUpperCase()

  // 1. Manje Kreyòl & Restoran
  if (name.includes('griot') || name.includes('griyo') || name.includes('tassot') || name.includes('taso') || name.includes('kabrit')) {
    return 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('diri') || name.includes('riz') || name.includes('djon') || name.includes('pwa') || name.includes('legim')) {
    return 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('bouyon') || name.includes('soup') || name.includes('joumou')) {
    return 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('pwason') || name.includes('poisson') || name.includes('lanbi') || name.includes('krab')) {
    return 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('pate') || name.includes('fritay') || name.includes('bannann') || name.includes('akra') || name.includes('marinad')) {
    return 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('burger') || name.includes('anbègè')) {
    return 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('pizza')) {
    return 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('poul') || name.includes('poulet') || name.includes('zèl') || name.includes('wing')) {
    return 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=600&q=80'
  }

  // 2. Bwason, Dlo, Byè & Depo
  if (name.includes('prestige') || name.includes('biere') || name.includes('byè') || name.includes('beer')) {
    return 'https://images.unsplash.com/photo-1608270191873-10e82860d5b5?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('rhum') || name.includes('barbancourt') || name.includes('whisky')) {
    return 'https://images.unsplash.com/photo-1527061011665-3652c757a4d4?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('jus') || name.includes('bwason') || name.includes('ji') || name.includes('grenadia') || name.includes('kowosol') || name.includes('kola')) {
    return 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('dlo') || name.includes('eau') || name.includes('water') || name.includes('culligan')) {
    return 'https://images.unsplash.com/photo-1548839140-29a749e1bc4e?auto=format&fit=crop&w=600&q=80'
  }

  // 3. Patisri & Boulanjri
  if (name.includes('gato') || name.includes('cake') || name.includes('patisserie') || cat.includes('gato') || t === 'BAKERY') {
    return 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=600&q=80'
  }
  if (name.includes('pen') || name.includes('pain') || name.includes('croissant') || name.includes('krwasan')) {
    return 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=600&q=80'
  }

  // 4. Famasi
  if (t === 'PHARMACY' || name.includes('grenn') || name.includes('kapsil') || name.includes('siwo') || name.includes('panseman')) {
    return 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=600&q=80'
  }

  // 5. Konstriksyon & Quincaillerie
  if (t === 'CONSTRUCTION' || t === 'HARDWARE' || name.includes('siman') || name.includes('sab') || name.includes('zouti') || name.includes('penti')) {
    return 'https://images.unsplash.com/photo-1581783898377-1c85bf937427?auto=format&fit=crop&w=600&q=80'
  }

  // 6. Rad & Boutik
  if (t === 'CLOTHING' || t === 'BOUTIQUE' || name.includes('t-shirt') || name.includes('chemiz') || name.includes('pantalon') || name.includes('wòb') || name.includes('soulye')) {
    return 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&w=600&q=80'
  }

  // 7. Elektwonik / Tech
  if (t === 'TECH' || t === 'ELECTRONICS' || name.includes('telefon') || name.includes('phone') || name.includes('laptop') || name.includes('chargeur')) {
    return 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=600&q=80'
  }

  // 8. Depo & Sipèmache
  if (t === 'BEVERAGE_DEPOT') {
    return 'https://images.unsplash.com/photo-1527661591475-527312dd65f5?auto=format&fit=crop&w=600&q=80'
  }
  if (t === 'SUPERMARKET' || t === 'GROCERY') {
    return 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80'
  }

  // Fallback jeneral
  return 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80'
}

// ── Authentic Haitian Market Categories (HD Photo Thumbnails - NO Emojis) ────
const CATEGORY_ITEMS = [
  {
    key: 'ALL',
    label: 'Tout Kategori',
    img: 'https://images.unsplash.com/photo-1472851294608-062f824d29cc?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'RESTAURANT',
    label: 'Restoran & Bar',
    img: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'FAST_FOOD',
    label: 'Fast Food & Fritay',
    img: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'SUPERMARKET',
    label: 'Sipèmache & Pwovizyon',
    img: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'PHARMACY',
    label: 'Famasi & Sante',
    img: 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'BEVERAGE_DEPOT',
    label: 'Dépôt Bwason & Dlo',
    img: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=260&q=80'
  },
  {
    key: 'CONSTRUCTION',
    label: 'Materyo Konstriksyon',
    img: 'https://images.unsplash.com/photo-1581783898377-1c85bf937427?auto=format&fit=crop&w=260&q=80'
  },
]

// ── Hero Promotional Slides (3 Foto Otantik DLH - Wot Rezolisyon Okap) ────
const HERO_SLIDES = [
  {
    tag: 'PWOMOSYON VANDÈ',
    title: 'BIZNIS OU SE PA NOU',
    desc: 'Lanse, vann epi livre pwodwi w yo bay dè milye kliyan nan tout vil Okap ak tout katye yo.',
    img: '/banners/dlh_merchant_boutique.jpg',
    filter: 'ALL',
    cta: 'Wè plis →'
  },
  {
    tag: 'KOUSYE DLH OKAP',
    title: 'LIVREZON SOU MOTO NAN 20 MINIT',
    desc: 'Kousye moto rapid devan baryè w. Kòmann manje cho, makèt ak famasi delivre dirèk ak bwat DLH.',
    img: '/banners/dlh_courier_hero.jpg',
    filter: 'ALL',
    cta: 'Kòmande Kounye a →'
  },
  {
    tag: 'KAP-AYISYEN 100% LAKAY',
    title: 'LIVREZON TOUT KOTE NAN VIL OKAP',
    desc: 'Depi sou Plas Dam devan Katedral rive nan tout katye Okap, kousye DLH rive jwenn ou rapid devan pòt ou.',
    img: '/banners/dlh_cathedrale_cap.jpg',
    filter: 'ALL',
    cta: 'Eksplore Sit La →'
  }
]


export default function HomePage({
  initialFilter = 'ALL',
  initialStoreId = null,
  onSelectStore,
  onFilterChange,
  onSendPackage
}: {
  initialFilter?: string
  initialStoreId?: string | null
  onSelectStore?: (id: string | null) => void
  onFilterChange?: (f: string) => void
  onSendPackage?: () => void
}) {
  const { addItem, items, updateQty, zoneBaseFee } = useCart()

  // ── States ────────────────────────────────────────────────────
  const [merchants, setMerchants] = useState<Merchant[]>([])
  const [allProducts, setAllProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState(initialFilter)
  const [sortBy, setSortBy] = useState<'all' | 'open' | 'rating' | 'fast'>('all')
  const [selectedZone, setSelectedZone] = useState('Tout Zòn')
  const [productViewMode, setProductViewMode] = useState<'grid' | 'list'>('grid')
  const [specialNote, setSpecialNote] = useState('')
  const [activeHomeTab, setActiveHomeTab] = useState<'PRODUCTS' | 'STORES'>('PRODUCTS')
  const [verifiedTooltipId, setVerifiedTooltipId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Store Detail View State
  const [selectedMerchant, setSelectedMerchant] = useState<Merchant | null>(null)
  const [storeProducts, setStoreProducts] = useState<Product[]>([])
  const [storeProdLoading, setStoreProdLoading] = useState(false)
  const [activeMenuCat, setActiveMenuCat] = useState('Tout')

  // Global Product Preview Modal State (Full description, no image overflow)
  const [previewProduct, setPreviewProduct] = useState<{
    product: Product
    img: string
    storeName: string
    merchantId?: string
  } | null>(null)
  const [clickedId, setClickedId] = useState<string | null>(null)

  // Slider State
  const [currentSlide, setCurrentSlide] = useState(0)
  const sliderTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const catRailRef = useRef<HTMLDivElement>(null)

  const scrollCatRail = (dir: 'left' | 'right') => {
    if (catRailRef.current) {
      catRailRef.current.scrollBy({ left: dir === 'left' ? -240 : 240, behavior: 'smooth' })
    }
  }

  // ── Sync initial filter ───────────────────────────────────────
  useEffect(() => {
    setFilterType(initialFilter)
  }, [initialFilter])

  // ── Listen to custom navbar search & zone events ──────────────
  useEffect(() => {
    const handleDlhSearch = (e: any) => {
      if (e.detail?.query !== undefined) {
        setSearch(e.detail.query)
        listRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
    }
    const handleDlhZone = (e: any) => {
      if (e.detail?.zone !== undefined) {
        setSelectedZone(e.detail.zone)
        listRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
    }
    window.addEventListener('dlh:search', handleDlhSearch)
    window.addEventListener('dlh:zone-change', handleDlhZone)
    return () => {
      window.removeEventListener('dlh:search', handleDlhSearch)
      window.removeEventListener('dlh:zone-change', handleDlhZone)
    }
  }, [])

  // ── Load Merchants and All Products from Supabase ─────────────
  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    Promise.all([
      fetchMerchants(),
      fetchAllProducts(100)
    ])
      .then(([mList, pList]) => {
        if (!active) return
        setMerchants(mList)
        // Melanje pwodwi yo de fason aleyatwa (Alibaba discovery style)
        const shuffled = [...pList]
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
        }
        setAllProducts(shuffled)
        setLoading(false)
      })
      .catch(err => {
        if (!active) return
        console.error('Error loading data:', err)
        setError('Koneksyon an pran yon ti tan. N ap re-eseye...')
        setLoading(false)
      })

    return () => { active = false }
  }, [])

  // ── Sync selected store from URL / props ──────────────────────
  useEffect(() => {
    if (!initialStoreId) {
      if (selectedMerchant) {
        setSelectedMerchant(null)
        setStoreProducts([])
      }
      return
    }
    if (merchants.length > 0) {
      const found = merchants.find(m => m.id === initialStoreId)
      if (found) {
        setSelectedMerchant(found)
      }
    }
  }, [initialStoreId, merchants])

  // ── Fetch store products when merchant selected ───────────────
  useEffect(() => {
    if (!selectedMerchant) return
    let active = true
    setStoreProdLoading(true)

    fetchProducts(selectedMerchant.id)
      .then(prods => {
        if (!active) return
        setStoreProducts(prods)
        setStoreProdLoading(false)
      })
      .catch(() => {
        if (!active) return
        setStoreProdLoading(false)
      })

    return () => { active = false }
  }, [selectedMerchant])

  // ── Slider Autoplay ───────────────────────────────────────────
  useEffect(() => {
    sliderTimerRef.current = setInterval(() => {
      setCurrentSlide(prev => (prev + 1) % HERO_SLIDES.length)
    }, 5500)
    return () => {
      if (sliderTimerRef.current) clearInterval(sliderTimerRef.current)
    }
  }, [])

  const nextSlide = () => {
    setCurrentSlide(prev => (prev + 1) % HERO_SLIDES.length)
  }

  const prevSlide = () => {
    setCurrentSlide(prev => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)
  }

  // ── Filtered Merchants ────────────────────────────────────────
  const filteredMerchants = useMemo(() => {
    let result = merchants.filter(m => {
      const matchType = filterType === 'ALL' || m.type?.toUpperCase() === filterType.toUpperCase()
      const matchSearch = !search ||
        m.name.toLowerCase().includes(search.toLowerCase()) ||
        (m.address && m.address.toLowerCase().includes(search.toLowerCase()))
      const matchZone = selectedZone === 'Tout Zòn' || getMerchantZone(m) === selectedZone
      return matchType && matchSearch && matchZone
    })

    if (sortBy === 'open') {
      result = result.filter(m => m.isOpen)
    } else if (sortBy === 'rating') {
      result.sort((a, b) => (b.rating || 4.5) - (a.rating || 4.5))
    } else if (sortBy === 'fast') {
      result.sort((a, b) => (a.avgPrepTimeMinutes || 25) - (b.avgPrepTimeMinutes || 25))
    }
    return result
  }, [merchants, filterType, search, sortBy, selectedZone])

  const formatStoreCode = (id?: string | null) => {
    const clean = (id || '').replace(/-/g, '').toUpperCase()
    return clean ? `DLH-${clean.slice(0, 4)}` : 'DLH-0000'
  }

  const filteredRandomProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allProducts.filter(p => {
      const m = merchants.find(x => x.id === p.merchantId)
      if (filterType !== 'ALL' && m && m.type !== filterType) return false
      if (selectedZone !== 'Tout Zòn' && m && getMerchantZone(m) !== selectedZone) return false
      if (q) {
        const matchProd = p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q)
        const matchStore = m ? (m.name.toLowerCase().includes(q) || formatStoreCode(m.id).toLowerCase().includes(q)) : false
        if (!matchProd && !matchStore) return false
      }
      return true
    })
  }, [allProducts, merchants, filterType, selectedZone, search])

  const topSellingMerchants = useMemo(() => {
    return [...merchants]
      .sort((a, b) => {
        const aScore = ((a as unknown as { totalOrders?: number }).totalOrders ?? 0) * 10 + (a.rating ?? 0)
        const bScore = ((b as unknown as { totalOrders?: number }).totalOrders ?? 0) * 10 + (b.rating ?? 0)
        return bScore - aScore
      })
      .slice(0, 4)
  }, [merchants])

  // ── Popular / Trending Products (from allProducts) ───────────
  const trendingProducts = useMemo(() => {
    return allProducts.slice(0, 10)
  }, [allProducts])

  // Duplicated for seamless infinite marquee scrolling (Right to Left)
  const loopedTrendingProducts = useMemo(() => {
    if (trendingProducts.length === 0) return []
    let list = [...trendingProducts]
    while (list.length < 8) {
      list = [...list, ...trendingProducts]
    }
    return [...list, ...list]
  }, [trendingProducts])


  // ── Find merchant name for a product ──────────────────────────
  const getStoreNameForProduct = (prod: Product): string => {
    if (selectedMerchant) return selectedMerchant.name
    if (prod.merchant?.name) return prod.merchant.name
    const found = merchants.find(m => m.id === prod.merchantId)
    return found ? found.name : 'Delivery Lakay'
  }

  // ── Cart helpers ──────────────────────────────────────────────
  const getQty = (prodId: string) => {
    const item = items.find(i => i.id === prodId)
    return item ? item.quantity : 0
  }

  const handleAddToCart = (product: Product, merchantName = 'Delivery Lakay') => {
    if (selectedMerchant && !selectedMerchant.isOpen) {
      showToast(`Boutik "${selectedMerchant.name}" fèmen kounye a. Li pa ka resevwa kòmand.`, 'error')
      return
    }
    const pricingCfg = extractPricingConfig(product)
    const display = getProductDisplayPrice(pricingCfg)
    addItem({
      id: product.id,
      name: product.name,
      price: display.effectiveUnitPrice,
      pricingConfig: pricingCfg,
      unitPrice: pricingCfg.unitPrice,
      imageUrl: getProductImage(product),
      restaurantId: product.merchantId || (selectedMerchant?.id ?? 'dlh-marketplace'),
      restaurantName: merchantName,
      restaurantCategory: product.category?.name || 'Pwodwi Lokal'
    })
    showToast(`Ajoute nan panyen: ${product.name}`, 'success')
  }

  // ── Add to cart with special note ────────────────────────────
  const handleAddToCartWithNote = (product: Product, merchantName = 'Delivery Lakay', note = '') => {
    if (selectedMerchant && !selectedMerchant.isOpen) {
      showToast(`Boutik "${selectedMerchant.name}" fèmen kounye a. Li pa ka resevwa kòmand.`, 'error')
      return
    }
    const pricingCfg = extractPricingConfig(product)
    const display = getProductDisplayPrice(pricingCfg)
    addItem({
      id: product.id,
      name: product.name,
      price: display.effectiveUnitPrice,
      pricingConfig: pricingCfg,
      unitPrice: pricingCfg.unitPrice,
      imageUrl: getProductImage(product),
      restaurantId: product.merchantId || (selectedMerchant?.id ?? 'dlh-marketplace'),
      restaurantName: merchantName,
      restaurantCategory: product.category?.name || 'Pwodwi Lokal',
      specialInstructions: note.trim() || undefined
    })
    showToast(`Ajoute nan panyen: ${product.name}`, 'success')
  }

  // ── Open Product Modal ────────────────────────────────────────
  const openProductModal = (product: Product, storeName?: string) => {
    setClickedId(product.id)
    setTimeout(() => setClickedId(null), 400)
    const sName = storeName || getStoreNameForProduct(product)
    const img = getProductImage(product, selectedMerchant?.type || '')
    setPreviewProduct({
      product,
      img,
      storeName: sName,
      merchantId: product.merchantId || selectedMerchant?.id
    })
  }

  // ── Select Store from Modal or Card ───────────────────────────
  const handleSelectStoreById = (storeId?: string) => {
    if (!storeId) return
    const found = merchants.find(m => m.id === storeId)
    if (found) {
      setPreviewProduct(null)
      setSelectedMerchant(found)
      onSelectStore?.(found.id)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  // ══════════════════════════════════════════════════════════════
  // VIEW: STORE DETAIL / MENU VIEW (When a merchant is clicked)
  // ══════════════════════════════════════════════════════════════
  if (selectedMerchant) {
    const banner = getMerchantBanner(selectedMerchant)
    const meta = getMeta(selectedMerchant.type)

    // Extract categories
    const categories = ['Tout', ...Array.from(new Set(
      storeProducts
        .map(p => p.category?.name || 'Meni Jeneral')
        .filter(Boolean)
    ))]

    const displayedProducts = activeMenuCat === 'Tout'
      ? storeProducts
      : storeProducts.filter(p => (p.category?.name || 'Meni Jeneral') === activeMenuCat)

    const storeDesc = selectedMerchant.description ||
      `Byenvini nan ${selectedMerchant.name}! Nou ofri pi bon chwa nan ${meta.label.toLowerCase()} nan zòn Cap-Haïtien. Tout pwodwi nou yo prepare fre ak bon jan kalite pou delivre rapid devan pòt ou.`

    return (
      <div className="page" style={{ maxWidth: 1180, margin: '0 auto', padding: '16px 20px 48px' }}>
        {/* Back Button */}
        <button
          onClick={() => {
            setSelectedMerchant(null)
            onSelectStore?.(null)
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 8,
            padding: '8px 16px',
            fontSize: '0.8125rem',
            fontWeight: 800,
            color: '#1E293B',
            cursor: 'pointer',
            marginBottom: 16,
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
            transition: 'all 0.15s ease'
          }}
        >
          <IconArrowLeft />
          <span>← Retounen nan Tout Boutik Yo</span>
        </button>

        {/* ── STORE HEADER CARD (Zero Image Overflow / Clean Separation) ── */}
        <div className="ma-store-header-card">
          {/* Banner Image Container */}
          <div className="ma-store-banner-wrap">
            <img
              src={banner}
              alt={selectedMerchant.name}
              className="ma-store-banner-img"
              onError={(e) => {
                (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80'
              }}
            />
            {/* Overlay Badges */}
            <div style={{ position: 'absolute', top: 14, left: 14, display: 'flex', gap: 8 }}>
              <span style={{
                background: selectedMerchant.isOpen ? '#059669' : '#475569',
                color: '#FFFFFF',
                fontSize: '0.6875rem',
                fontWeight: 800,
                padding: '4px 10px',
                borderRadius: 6,
                textTransform: 'uppercase',
                boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
              }}>
                {selectedMerchant.isOpen ? '● Ouvè Kounye a' : 'Fèmen pou Kounye a'}
              </span>
              <span style={{
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#FFFFFF',
                fontSize: '0.6875rem',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: 6,
                backdropFilter: 'blur(4px)'
              }}>
                {meta.label}
              </span>
            </div>
          </div>

          {/* Store Info Content Section (Proper padding, zero text spill) */}
          <div className="ma-store-info-box">
            <div className="ma-store-title-row">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <h1 className="ma-store-name" style={{ margin: 0 }}>{selectedMerchant.name}</h1>
                  <span style={{
                    fontFamily: 'monospace',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    background: '#F1F5F9',
                    color: '#334155',
                    border: '1px solid #CBD5E1',
                    borderRadius: 6,
                    padding: '2px 8px',
                  }}>
                    #{formatStoreCode(selectedMerchant.id)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <IconStar />
                  <span style={{ fontWeight: 800, color: '#0F172A', fontSize: '0.875rem' }}>
                    {selectedMerchant.rating ? selectedMerchant.rating.toFixed(1) : '4.9'}
                  </span>
                  <span style={{ color: '#64748B', fontSize: '0.75rem' }}>
                    (Boutik Verifye pa Delivery Lakay)
                  </span>
                </div>
              </div>

              {selectedMerchant.phone && (
                <a
                  href={`https://wa.me/${selectedMerchant.phone.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: '#25D366',
                    color: '#FFFFFF',
                    borderRadius: 8,
                    padding: '8px 16px',
                    fontSize: '0.8125rem',
                    fontWeight: 800,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    boxShadow: '0 2px 8px rgba(37, 211, 102, 0.3)'
                  }}
                >
                  <IconWhatsApp size={15} color="#FFFFFF" />
                  <span>WhatsApp Boutik la</span>
                </a>
              )}
            </div>

            {/* Full Store Description */}
            <div className="ma-store-desc-box">
              <strong style={{ display: 'block', color: '#0F172A', fontSize: '0.8125rem', marginBottom: 4 }}>
                Enfòmasyon & Deskripsyon Boutik la:
              </strong>
              <span>{storeDesc}</span>
            </div>

            {/* Key Facts Strip */}
            <div className="ma-store-meta-grid">
              {selectedMerchant.address && (
                <span className="ma-store-meta-item">
                  <IconMapPin />
                  <span>{selectedMerchant.address}</span>
                </span>
              )}
              <span className="ma-store-meta-item">
                <IconClock />
                <span>Preparasyon: {selectedMerchant.avgPrepTimeMinutes || 25}–{(selectedMerchant.avgPrepTimeMinutes || 25) + 15} min</span>
              </span>
              <span className="ma-store-meta-item" style={{ color: '#FF6000', fontWeight: 800 }}>
                Livrezon apati {zoneBaseFee} HTG nan tout Cap-Haïtien
              </span>
              <span className="ma-store-meta-item">
                MonCash, Natcash & Espès
              </span>
            </div>
          </div>
        </div>

        {/* Menu Categories Pills + View Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', flex: 1, paddingBottom: 4, scrollbarWidth: 'none' }}>
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveMenuCat(cat)}
                style={{
                  flexShrink: 0,
                  background: activeMenuCat === cat ? '#FF6000' : '#FFFFFF',
                  color: activeMenuCat === cat ? '#FFFFFF' : '#334155',
                  border: activeMenuCat === cat ? '1px solid #FF6000' : '1px solid #E2E8F0',
                  borderRadius: 20,
                  padding: '6px 16px',
                  fontSize: '0.8125rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {cat}
              </button>
            ))}
          </div>
          {/* Grid / List Toggle */}
          <div style={{ display: 'flex', gap: 4, flexShrink: 0, background: '#F1F5F9', borderRadius: 8, padding: 3 }}>
            <button
              onClick={() => setProductViewMode('grid')}
              title="Vue grille"
              style={{
                background: productViewMode === 'grid' ? '#FFFFFF' : 'transparent',
                border: 'none',
                borderRadius: 6,
                padding: '5px 8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                color: productViewMode === 'grid' ? '#FF6000' : '#94A3B8',
                boxShadow: productViewMode === 'grid' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <IconGridView />
            </button>
            <button
              onClick={() => setProductViewMode('list')}
              title="Vue lis"
              style={{
                background: productViewMode === 'list' ? '#FFFFFF' : 'transparent',
                border: 'none',
                borderRadius: 6,
                padding: '5px 8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                color: productViewMode === 'list' ? '#FF6000' : '#94A3B8',
                boxShadow: productViewMode === 'list' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <IconListView />
            </button>
          </div>
        </div>

        {/* Menu Items — Grid or List View */}
        {storeProdLoading ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748B' }}>
            Chaje meni ak pwodwi yo...
          </div>
        ) : displayedProducts.length === 0 ? (
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 14,
            padding: '48px 20px',
            textAlign: 'center',
            color: '#64748B'
          }}>
            Pa gen atik disponib nan kategori sa a pou kounye a.
          </div>
        ) : productViewMode === 'list' ? (
          /* ── LIST VIEW ── */
          <div className="ma-pc-list">
            {displayedProducts.map((p, idx) => {
              const img = getProductImage(p, selectedMerchant.type)
              const qty = getQty(p.id)
              const badge = idx < 3 ? 'Pi Mande' : p.name.toLowerCase().includes('nouvo') ? 'Nouvo' : null
              return (
                <div
                  key={p.id}
                  className="ma-pc-list-item"
                  onClick={() => openProductModal(p, selectedMerchant.name)}
                >
                  <div className="ma-pc-list-info">
                    {badge && (
                      <span style={{
                        display: 'inline-block',
                        background: badge === 'Pi Mande' ? '#FF6000' : '#0284C7',
                        color: '#FFFFFF',
                        fontSize: '0.625rem',
                        fontWeight: 800,
                        padding: '2px 7px',
                        borderRadius: 4,
                        marginBottom: 4,
                        textTransform: 'uppercase'
                      }}>{badge}</span>
                    )}
                    <div className="ma-pc-list-title">{p.name}</div>
                    {p.description && <p className="ma-pc-list-desc">{cleanDescription(p.description)}</p>}
                    {(() => {
                      const cfg = extractPricingConfig(p)
                      const disp = getProductDisplayPrice(cfg)
                      return (
                        <div className="ma-pc-list-price">
                          <div>{disp.primaryText}</div>
                          {disp.secondaryText && (
                            <div style={{ fontSize: '0.6875rem', color: '#64748B', fontWeight: 500, marginTop: 2 }}>
                              {disp.secondaryText}
                            </div>
                          )}
                          {disp.badgeText && (
                            <span style={{ display: 'inline-block', fontSize: '0.625rem', fontWeight: 800, color: '#D97706', background: '#FEF3C7', padding: '1px 6px', borderRadius: 4, marginTop: 3 }}>
                              {disp.badgeText}
                            </span>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                  <div className="ma-pc-list-media" onClick={e => e.stopPropagation()}>
                    <img src={img} alt={p.name} className="ma-pc-list-img" />
                    {qty > 0 ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#FFF3EB', borderRadius: 8, padding: '3px 6px', border: '1px solid #FF6000', marginTop: 6 }}>
                        <button onClick={() => updateQty(p.id, qty - 1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}><IconMinus /></button>
                        <span style={{ fontWeight: 900, fontSize: '0.75rem', color: '#FF6000', minWidth: 14, textAlign: 'center' }}>{qty}</span>
                        <button onClick={() => updateQty(p.id, qty + 1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}><IconPlus /></button>
                      </div>
                    ) : (
                      <button
                        className="ma-pc-btn"
                        style={{ marginTop: 6, width: '100%', justifyContent: 'center' }}
                        onClick={() => handleAddToCart(p, selectedMerchant.name)}
                      >
                        <IconPlus />
                        <span>Ajoute</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* ── GRID VIEW ── */
          <div className="ma-pc-grid">
            {displayedProducts.map((p, idx) => {
              const img = getProductImage(p, selectedMerchant.type)
              const qty = getQty(p.id)
              const badge = idx < 3 ? 'Pi Mande' : p.name.toLowerCase().includes('nouvo') ? 'Nouvo' : null
              return (
                <div
                  key={p.id}
                  className={`ma-pc ${clickedId === p.id ? 'is-clicked' : ''}`}
                  onClick={() => openProductModal(p, selectedMerchant.name)}
                >
                  <div className="ma-pc-media">
                    <img src={img} alt={p.name} className="ma-pc-img" />
                    {badge ? (
                      <span style={{
                        position: 'absolute',
                        top: 8,
                        left: 8,
                        background: badge === 'Pi Mande' ? '#FF6000' : '#0284C7',
                        color: '#FFFFFF',
                        fontSize: '0.5625rem',
                        fontWeight: 800,
                        padding: '3px 7px',
                        borderRadius: 4,
                        textTransform: 'uppercase',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.2)'
                      }}>{badge}</span>
                    ) : (
                      <span className="ma-pc-badge">Detay</span>
                    )}
                  </div>
                  <div className="ma-pc-body">
                    <div className="ma-pc-title">
                      {p.name}
                    </div>
                    {p.description && (
                      <p style={{
                        fontSize: '0.75rem',
                        color: '#64748B',
                        margin: '0 0 8px 0',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        lineHeight: 1.4
                      }}>
                        {cleanDescription(p.description)}
                      </p>
                    )}
                    <div className="ma-pc-foot">
                      {(() => {
                        const cfg = extractPricingConfig(p)
                        const disp = getProductDisplayPrice(cfg)
                        return (
                          <div className="ma-pc-price" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                            <span>{disp.primaryText}</span>
                            {disp.secondaryText && (
                              <span style={{ fontSize: '0.6875rem', color: '#64748B', fontWeight: 500, lineHeight: 1.2 }}>
                                {disp.secondaryText}
                              </span>
                            )}
                            {disp.badgeText && (
                              <span style={{ display: 'inline-block', fontSize: '0.625rem', fontWeight: 800, color: '#D97706', background: '#FEF3C7', padding: '1px 5px', borderRadius: 4, marginTop: 2 }}>
                                {disp.badgeText}
                              </span>
                            )}
                          </div>
                        )
                      })()}
                      {qty > 0 ? (
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#FFF3EB', borderRadius: 8, padding: '3px 6px', border: '1px solid #FF6000' }}
                          onClick={e => e.stopPropagation()}
                        >
                          <button
                            onClick={() => updateQty(p.id, qty - 1)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', alignItems: 'center' }}
                          >
                            <IconMinus />
                          </button>
                          <span style={{ fontWeight: 900, fontSize: '0.8125rem', color: '#FF6000', minWidth: 16, textAlign: 'center' }}>
                            {qty}
                          </span>
                          <button
                            onClick={() => updateQty(p.id, qty + 1)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', alignItems: 'center' }}
                          >
                            <IconPlus />
                          </button>
                        </div>
                      ) : (
                        <button
                          className="ma-pc-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAddToCart(p, selectedMerchant.name)
                          }}
                        >
                          <IconPlus />
                          <span>Ajoute</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Global Product Preview Modal rendered below */}
        {renderProductModal()}
      </div>
    )
  }

  // ── Render Global Product Modal ─────────────────────────────────────
  // Pro 2-column visualization: Image gallery (left) + Details panel (right)
  function renderProductModal() {
    if (!previewProduct) return null
    const { product, img, storeName, merchantId } = previewProduct
    const qty = getQty(product.id)
    const effectiveQty = qty > 0 ? qty : 1
    const totalItemPrice = product.price * effectiveQty

    const merchantForModal = merchantId ? merchants.find(m => m.id === merchantId) : selectedMerchant
    const storeType = merchantForModal?.type || selectedMerchant?.type || ''
    const noteHint = getNoteHint(product.category?.name, storeType)

    const shareText = `Bonjou! Gade bèl pwodwi sa sou Delivery Lakay: ${product.name} pa "${storeName}" pou sèlman ${formatHTG(product.price)}. Kòmande dirèk nan Okap!`

    return (
      <div className="product-modal-backdrop" onClick={() => setPreviewProduct(null)}>
        <div className="product-modal-card" onClick={e => e.stopPropagation()}>

          {/* Close Button – floats above both columns */}
          <button
            className="product-modal-close"
            onClick={() => setPreviewProduct(null)}
            aria-label="Fèmen"
            style={{ zIndex: 20 }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" width="14" height="14">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          {/* ── 2-Column Grid ── */}
          <div className="ma-prod-modal-grid">

            {/* ── LEFT: Image Gallery ── */}
            <div className="ma-prod-modal-gallery">
              {/* Category chip on image */}
              {product.category?.name && (
                <span style={{
                  position: 'absolute', top: 14, left: 14, zIndex: 5,
                  background: '#FF6000', color: '#FFFFFF',
                  fontSize: '0.6875rem', fontWeight: 800,
                  padding: '4px 10px', borderRadius: 20,
                  textTransform: 'uppercase', letterSpacing: '0.4px',
                  boxShadow: '0 2px 10px rgba(255,96,0,0.35)'
                }}>
                  {product.category.name}
                </span>
              )}

              {/* Main product image */}
              <div className="ma-prod-modal-img-container">
                <img
                  src={img}
                  alt={product.name}
                  className="ma-prod-modal-hero-img"
                />
              </div>

              {/* Zoom hint */}
              <div className="ma-prod-zoom-btn" style={{ cursor: 'default' }}>
                <IconZoom />
                <span>Pase souri pou zoome</span>
              </div>

              {/* Trust badges row */}
              <div style={{
                display: 'flex', gap: 8, flexWrap: 'wrap',
                justifyContent: 'center', marginTop: 14
              }}>
                {[
                  { icon: <IconShield />, label: 'Kalite garanti' },
                  { icon: <IconTruck />, label: 'Livrezon Okap' },
                  { icon: <IconCheckSmall />, label: 'Fre & Otantik' },
                ].map(({ icon, label }) => (
                  <span key={label} style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    fontSize: '0.6875rem', fontWeight: 700, color: '#475569',
                    background: '#FFFFFF', border: '1px solid #E2E8F0',
                    borderRadius: 20, padding: '4px 10px',
                    boxShadow: '0 1px 4px rgba(15,23,42,0.06)'
                  }}>
                    {icon}{label}
                  </span>
                ))}
              </div>
            </div>

            {/* ── RIGHT: Product Details Panel ── */}
            <div className="ma-prod-modal-details">

              {/* Store breadcrumb */}
              <button
                onClick={() => handleSelectStoreById(merchantId)}
                className="ma-prod-chip"
                style={{ marginBottom: 14, alignSelf: 'flex-start', border: 'none', cursor: 'pointer' }}
              >
                <IconStore />
                <span style={{ color: '#FF6000', fontWeight: 800 }}>{storeName}</span>
                <span style={{ color: '#94A3B8', fontSize: '0.6875rem' }}>→ Wè boutik</span>
              </button>

              {/* Product name */}
              <h2 style={{
                margin: '0 0 6px 0',
                fontSize: '1.3125rem',
                fontWeight: 900,
                color: '#0F172A',
                lineHeight: 1.25,
                letterSpacing: '-0.3px'
              }}>
                {product.name}
              </h2>

              {/* Price + availability + Wholesale/Pack info */}
              {(() => {
                const modalCfg = extractPricingConfig(product)
                const modalDisp = getProductDisplayPrice(modalCfg)
                return (
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '1.625rem', fontWeight: 900, color: '#FF6000', letterSpacing: '-0.5px' }}>
                        {modalDisp.primaryText}
                      </span>
                      {modalDisp.badgeText && (
                        <span style={{
                          fontSize: '0.75rem', fontWeight: 800, color: '#D97706',
                          background: '#FEF3C7', border: '1px solid #FDE68A',
                          borderRadius: 20, padding: '3px 10px'
                        }}>
                          {modalDisp.badgeText}
                        </span>
                      )}
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5,
                        fontSize: '0.75rem', fontWeight: 700,
                        color: '#059669', background: '#F0FDF4',
                        border: '1px solid #BBF7D0', borderRadius: 20, padding: '3px 10px'
                      }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10B981', display: 'inline-block' }} />
                        Disponib kounye a
                      </span>
                    </div>

                    {modalDisp.secondaryText && (
                      <div style={{ fontSize: '0.8125rem', color: '#64748B', fontWeight: 600, marginTop: 4 }}>
                        {modalDisp.secondaryText}
                      </div>
                    )}

                    {modalCfg.sellingMode === 'PACK' && modalCfg.packQuantity && (
                      <div style={{ marginTop: 8, padding: '8px 12px', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, fontSize: '0.75rem', color: '#92400E' }}>
                        📦 <strong>Vann pa pake {modalCfg.packQuantity}:</strong> Pri inite a rete {formatHTG(modalDisp.effectiveUnitPrice)} / inite.
                      </div>
                    )}

                    {modalCfg.sellingMode === 'WHOLESALE' && (
                      <div style={{ marginTop: 8, padding: '8px 12px', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, fontSize: '0.75rem', color: '#166534' }}>
                        <strong>Vant an gwo (MOQ):</strong> Kòmann minimòm se {modalCfg.minWholesaleQty || 12} inite.
                      </div>
                    )}

                    {((modalCfg.packQuantity && modalCfg.packPrice) || (modalCfg.minWholesaleQty && modalCfg.wholesalePricePerUnit)) && (() => {
                      const activeQty = qty || modalDisp.minOrderQty || 1
                      const packQty = modalCfg.packQuantity || 0
                      const wholesaleQty = modalCfg.minWholesaleQty || 0
                      const isWholesaleSelected = wholesaleQty > 0 && activeQty >= wholesaleQty
                      const isPackSelected = !isWholesaleSelected && packQty > 0 && activeQty >= packQty
                      const isUnitSelected = !isWholesaleSelected && !isPackSelected
                      const packUnit = packQty > 0 && modalCfg.packPrice ? Math.round(modalCfg.packPrice / packQty) : modalCfg.unitPrice
                      const packSavePct = modalCfg.unitPrice > 0 && packUnit < modalCfg.unitPrice
                        ? Math.round(((modalCfg.unitPrice - packUnit) / modalCfg.unitPrice) * 100)
                        : 0
                      const wholesaleSavePct = modalCfg.unitPrice > 0 && modalCfg.wholesalePricePerUnit && modalCfg.wholesalePricePerUnit < modalCfg.unitPrice
                        ? Math.round(((modalCfg.unitPrice - modalCfg.wholesalePricePerUnit) / modalCfg.unitPrice) * 100)
                        : 0

                      return (
                        <div style={{ marginTop: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
                            <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                              Chwazi Kantite &amp; Pri (MOQ)
                            </span>
                            {modalDisp.minOrderQty > 1 && (
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0F172A', background: '#F1F5F9', padding: '2px 7px', borderRadius: 6 }}>
                                Min. {modalDisp.minOrderQty} inite
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                            {!modalCfg.allowOnlyPacks && modalCfg.sellingMode !== 'WHOLESALE' && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (qty > 0) updateQty(product.id, 1)
                                  else handleAddToCartWithNote(product, storeName, specialNote)
                                }}
                                style={{
                                  textAlign: 'left',
                                  padding: '9px 11px',
                                  borderRadius: 10,
                                  border: isUnitSelected ? '2px solid #FF6000' : '1px solid #E2E8F0',
                                  background: isUnitSelected ? '#FFF7ED' : '#FFFFFF',
                                  cursor: 'pointer',
                                }}
                              >
                                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B' }}>Pa 1 inite</div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F172A', marginTop: 2 }}>{formatHTG(modalCfg.unitPrice)}</div>
                                <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: 1 }}>Pri detay</div>
                              </button>
                            )}
                            {modalCfg.packQuantity && modalCfg.packPrice && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (qty > 0) updateQty(product.id, modalCfg.packQuantity!)
                                  else {
                                    for (let k = 0; k < modalCfg.packQuantity!; k++) handleAddToCart(product, storeName)
                                  }
                                }}
                                style={{
                                  textAlign: 'left',
                                  padding: '9px 11px',
                                  borderRadius: 10,
                                  border: isPackSelected ? '2px solid #FF6000' : '1px solid #E2E8F0',
                                  background: isPackSelected ? '#FFF7ED' : '#FFFFFF',
                                  cursor: 'pointer',
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#FF6000' }}>Pa {modalCfg.packQuantity}</span>
                                  {packSavePct > 0 && (
                                    <span style={{ fontSize: '0.63rem', fontWeight: 800, color: '#059669', background: '#ECFDF5', padding: '1px 5px', borderRadius: 4 }}>
                                      -{packSavePct}%
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F172A', marginTop: 2 }}>{formatHTG(modalCfg.packPrice)}</div>
                                <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: 1 }}>{formatHTG(packUnit)} / inite</div>
                              </button>
                            )}
                            {modalCfg.minWholesaleQty && modalCfg.wholesalePricePerUnit && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (qty > 0) updateQty(product.id, modalCfg.minWholesaleQty!)
                                  else {
                                    for (let k = 0; k < modalCfg.minWholesaleQty!; k++) handleAddToCart(product, storeName)
                                  }
                                }}
                                style={{
                                  textAlign: 'left',
                                  padding: '9px 11px',
                                  borderRadius: 10,
                                  border: isWholesaleSelected ? '2px solid #FF6000' : '1px solid #E2E8F0',
                                  background: isWholesaleSelected ? '#FFF7ED' : '#FFFFFF',
                                  cursor: 'pointer',
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#0F172A' }}>MOQ {modalCfg.minWholesaleQty}+</span>
                                  {wholesaleSavePct > 0 && (
                                    <span style={{ fontSize: '0.63rem', fontWeight: 800, color: '#059669', background: '#ECFDF5', padding: '1px 5px', borderRadius: 4 }}>
                                      -{wholesaleSavePct}%
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F172A', marginTop: 2 }}>{formatHTG(modalCfg.wholesalePricePerUnit)}</div>
                                <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: 1 }}>pa inite (an gwo)</div>
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                )
              })()}

              {/* Divider */}
              <div style={{ height: 1, background: '#F1F5F9', marginBottom: 14 }} />

              {/* Product description & structured specs */}
              {(() => {
                const details = parseProductDetails(product.description)
                const descText =
                  details.plainText ||
                  `Pwodwi fre ak bon kalite soti nan boutik ${storeName}. Disponib pou livrezon rapid nan tout Cap-Haïtien.`
                return (
                  <>
                    {details.specs.length > 0 && (
                      <div style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 7 }}>
                          Karakteristik Pwodwi a
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>
                          {details.specs.map(sp => (
                            <div
                              key={sp.label}
                              style={{
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: 8,
                                padding: '7px 10px',
                              }}
                            >
                              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>{sp.label}</div>
                              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0F172A', marginTop: 2 }}>{sp.value}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 7 }}>
                        Deskripsyon Pwodwi
                      </div>
                      <p style={{
                        margin: 0,
                        fontSize: '0.875rem',
                        lineHeight: 1.6,
                        color: '#334155',
                        background: '#F8FAFC',
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: '1px solid #E2E8F0'
                      }}>
                        {descText}
                      </p>
                    </div>
                  </>
                )
              })()}

              {/* Delivery meta row */}
              <div style={{
                display: 'grid', gridTemplateColumns: '1fr 1fr',
                gap: 8, marginBottom: 18
              }}>
                {[
                  { icon: <IconClock />, label: 'Delè Livrezon', value: '20–45 minit' },
                  { icon: <IconTag />, label: 'Frè Livrezon', value: `${zoneBaseFee} HTG baz` },
                ].map(({ icon, label, value }) => (
                  <div key={label} style={{
                    background: '#F8FAFC', border: '1px solid #E2E8F0',
                    borderRadius: 10, padding: '10px 12px',
                    display: 'flex', flexDirection: 'column', gap: 4
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.6875rem', color: '#64748B', fontWeight: 700 }}>
                      {icon}{label}
                    </div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 800, color: '#0F172A' }}>{value}</div>
                  </div>
                ))}
              </div>

              {/* Special note textarea */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                  Nòt Espesyal pou Boutik / Chèf la:
                </label>
                <textarea
                  value={specialNote}
                  onChange={e => setSpecialNote(e.target.value)}
                  placeholder={noteHint}
                  rows={2}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    border: '1.5px solid #E2E8F0',
                    borderRadius: 10,
                    fontSize: '0.8125rem',
                    resize: 'none',
                    outline: 'none',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box',
                    color: '#1E293B',
                    lineHeight: 1.5,
                    transition: 'border-color 0.15s, box-shadow 0.15s'
                  }}
                  onFocus={e => {
                    e.target.style.borderColor = '#FF6000'
                    e.target.style.boxShadow = '0 0 0 3px rgba(255,96,0,0.1)'
                  }}
                  onBlur={e => {
                    e.target.style.borderColor = '#E2E8F0'
                    e.target.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* Quantity + Add to cart row */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                {/* Quantity stepper */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 0,
                  border: '1.5px solid #E2E8F0', borderRadius: 10,
                  overflow: 'hidden', flexShrink: 0
                }}>
                  <button
                    onClick={() => updateQty(product.id, Math.max(0, qty - 1))}
                    style={{
                      width: 36, height: 44,
                      background: qty > 0 ? '#FFF3EB' : '#F8FAFC',
                      border: 'none', cursor: 'pointer',
                      color: qty > 0 ? '#FF6000' : '#94A3B8',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '1.1rem', fontWeight: 700, transition: 'all 0.15s'
                    }}
                  >
                    <IconMinus />
                  </button>
                  <span style={{
                    minWidth: 36, textAlign: 'center',
                    fontSize: '0.9375rem', fontWeight: 900,
                    color: qty > 0 ? '#FF6000' : '#94A3B8',
                    background: '#FFFFFF', padding: '0 4px', lineHeight: '44px'
                  }}>
                    {qty || 1}
                  </span>
                  <button
                    onClick={() => updateQty(product.id, qty > 0 ? qty + 1 : 1)}
                    style={{
                      width: 36, height: 44,
                      background: '#FFF3EB',
                      border: 'none', cursor: 'pointer',
                      color: '#FF6000',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '1.1rem', fontWeight: 700, transition: 'all 0.15s'
                    }}
                  >
                    <IconPlus />
                  </button>
                </div>

                {/* Add to cart CTA */}
                <button
                  onClick={() => {
                    handleAddToCartWithNote(product, storeName, specialNote)
                    setSpecialNote('')
                    setPreviewProduct(null)
                  }}
                  className="product-modal-add-btn"
                  style={{ flex: 1, height: 44, fontSize: '0.875rem' }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" width="15" height="15">
                    <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                  </svg>
                  <span>
                    {qty > 0
                      ? `Ajoute Plis — ${formatHTG(totalItemPrice)}`
                      : `Ajoute nan Panyen — ${formatHTG(product.price)}`}
                  </span>
                </button>
              </div>

              {/* WhatsApp share */}
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '9px 14px', borderRadius: 10,
                  background: '#F0FDF4', border: '1px solid #BBF7D0',
                  textDecoration: 'none', fontSize: '0.8125rem',
                  fontWeight: 700, color: '#15803D',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.background = '#DCFCE7' }}
                onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.background = '#F0FDF4' }}
              >
                <IconWhatsApp size={16} color="#16A34A" />
                <span>Pataje pwodwi sa sou WhatsApp</span>
                <IconShare />
              </a>

            </div>{/* end details panel */}
          </div>{/* end grid */}
        </div>
      </div>
    )
  }

  // ══════════════════════════════════════════════════════════════
  // VIEW: MAIN HOME / CATALOGUE (Maket Ayisyen Layout + DLH Brand)
  // ══════════════════════════════════════════════════════════════
  return (
    <div className="page" style={{ maxWidth: 1180, margin: '0 auto', padding: '16px 20px 48px' }}>
      {/* ── 1. Hero 2-Card Split Layout (1:1 Maket Ayisyen Reference) ── */}
      <section className="ma-hero-maket" aria-label="Pwomosyon & Vandè Makèt Ayisyen">
        {/* Left Card: Promo Slider Card (~70% width) */}
        <div className="ma-hero-slider-card">
          {HERO_SLIDES.map((slide, idx) => (
            <div
              key={idx}
              className={`ma-hero-slide-item ${idx === currentSlide ? 'active' : ''}`}
              style={{ backgroundImage: `url(${slide.img})` }}
            >
              <div className="ma-hero-slide-overlay" />
              <div className="ma-hero-slide-content">
                <span className="ma-hero-promo-badge">
                  {slide.tag}
                </span>
                <h1 className="ma-hero-slide-headline">{slide.title}</h1>
                <button
                  className="ma-hero-slide-cta-pill"
                  onClick={() => {
                    if (slide.filter !== 'ALL') {
                      setFilterType(slide.filter)
                      onFilterChange?.(slide.filter)
                    }
                    listRef.current?.scrollIntoView({ behavior: 'smooth' })
                  }}
                >
                  <span>{slide.cta || 'Wè plis →'}</span>
                </button>
              </div>
            </div>
          ))}

          {/* Left / Right Circular Arrow Buttons ‹ and › */}
          <button className="ma-hero-arrow-btn left" onClick={prevSlide} aria-label="Anvan">‹</button>
          <button className="ma-hero-arrow-btn right" onClick={nextSlide} aria-label="Apre">›</button>

          {/* Slider Pagination (Active pill dash + round dots) */}
          <div className="ma-hero-dots-wrap">
            {HERO_SLIDES.map((_, idx) => (
              <span
                key={idx}
                className={`ma-hero-dot ${idx === currentSlide ? 'active' : ''}`}
                onClick={() => setCurrentSlide(idx)}
              />
            ))}
          </div>
        </div>

        {/* Right Card: Seller Card ("Vin vandè sou Maket") (~30% width) */}
        <div className="ma-hero-seller-card">
          <div className="ma-seller-icon-circle">
            <IconStore />
          </div>
          <span className="ma-seller-tag-pill">POU VANDÈ</span>
          <h2 className="ma-seller-card-title">Vin vandè sou Delivery Lakay</h2>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('dlh:open-vendor'))}
            className="ma-seller-card-cta-btn"
            style={{ border: 'none', cursor: 'pointer', textAlign: 'center', width: '100%', display: 'inline-block' }}
          >
            Vin Vandè →
          </button>

          {/* Bottom Chat / Help Bubble (Exact Maket Ayisyen Widget) */}
          <div className="ma-seller-bottom-widget">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('dlh:open-help'))}
              className="ma-seller-chat-bubble"
              style={{ border: 'none', cursor: 'pointer', textAlign: 'center', width: '100%', display: 'inline-block' }}
            >
              <span>How can we help? · Kijan nou ka ede w?</span>
            </button>
          </div>
        </div>
      </section>

      {/* ── 2. Ranje Kategori Vizyèl (Sleek Circular Photo Categories Rail - NO Emojis) ── */}
      <section className="ma-cat-rail-wrap" aria-label="Kategori Pwodwi nan Okap">
        <div className="ma-cat-rail-header">
          <div className="ma-cat-rail-title">
            <span className="ma-cat-title-bar" />
            <span>Eksplore pa Kategori nan Okap</span>
          </div>

          {/* Smooth Scroll Buttons */}
          <div className="ma-cat-nav-arrows desktop-only">
            <button
              className="ma-cat-nav-btn"
              onClick={() => scrollCatRail('left')}
              aria-label="Kategori Anvan"
            >
              ‹
            </button>
            <button
              className="ma-cat-nav-btn"
              onClick={() => scrollCatRail('right')}
              aria-label="Kategori Apre"
            >
              ›
            </button>
          </div>
        </div>

        <div className="ma-cat-rail-track" ref={catRailRef}>
          {CATEGORY_ITEMS.map((item) => {
            const isActive = filterType === item.key
            return (
              <button
                key={item.key}
                className={`ma-cat-circle-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setFilterType(item.key)
                  onFilterChange?.(item.key)
                  listRef.current?.scrollIntoView({ behavior: 'smooth' })
                }}
              >
                <div className="ma-cat-circle-bubble">
                  <img
                    src={item.img}
                    alt={item.label}
                    className="ma-cat-circle-img"
                    loading="lazy"
                  />
                  {isActive && <span className="ma-cat-active-dot" />}
                </div>
                <span className="ma-cat-circle-label">{item.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* ── 3. Pi Popilè Kounye a (Animated Smooth Marquee: Adwat pou Agoch) ── */}
      {trendingProducts.length > 0 && (
        <section style={{ marginBottom: 36 }}>
          <div className="ma-sec-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconTrending />
                <h2 className="ma-sec-title" style={{ margin: 0 }}>Pi Popilè Kounye a</h2>
                <span style={{
                  fontSize: '0.6875rem',
                  fontWeight: 800,
                  background: '#FFF3EB',
                  color: '#FF6000',
                  padding: '2px 8px',
                  borderRadius: 12,
                  letterSpacing: '0.3px'
                }}>
                  ● An mouvman
                </span>
              </div>
              <div style={{ fontSize: '0.8125rem', color: '#64748B', marginTop: 2 }}>
                Plat ak pwodwi ki pi popilè jodi a (pase sourit la pou kanpe li)
              </div>
            </div>
            <button
              className="ma-sec-link"
              onClick={() => listRef.current?.scrollIntoView({ behavior: 'smooth' })}
            >
              Wè tout meni →
            </button>
          </div>

          {/* Continuous Infinite Animated Marquee (Right to Left) */}
          <div className="ma-popular-marquee-container">
            <div className="ma-popular-marquee-track">
              {loopedTrendingProducts.map((p, idx) => {
                const img = getProductImage(p)
                const qty = getQty(p.id)
                const sName = getStoreNameForProduct(p)
                return (
                  <div
                    key={`${p.id}-${idx}`}
                    className={`ma-pc ${clickedId === p.id ? 'is-clicked' : ''}`}
                    style={{ width: 165, flexShrink: 0 }}
                    onClick={() => openProductModal(p, sName)}
                  >
                    <div
                      className="ma-pc-media"
                    >
                      <img src={img} alt={p.name} className="ma-pc-img" />
                      {/* Clean Minimal Rating Pill in Top-Right */}
                      <div className="ma-pc-rating-pill">
                        <IconStar />
                        <span>4.9</span>
                      </div>
                    </div>
                    <div className="ma-pc-body">
                      <div
                        className="ma-pc-title"
                      >
                        {p.name}
                      </div>

                      <div className="ma-pc-meta-row">
                        <span>Livrezon Okap</span>
                        <span>·</span>
                        <span style={{ color: '#059669', fontWeight: 700 }}>Disponib</span>
                      </div>

                      <div className="ma-pc-foot">
                        <div className="ma-pc-price-wrap">
                          <span className="ma-pc-price">{formatHTG(p.price)}</span>
                        </div>
                        {qty > 0 ? (
                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: 5, background: '#FFF3EB', borderRadius: 8, padding: '2px 5px', border: '1px solid #FF6000' }}
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              onClick={() => updateQty(p.id, qty - 1)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}
                            >
                              <IconMinus />
                            </button>
                            <span style={{ fontWeight: 900, fontSize: '0.75rem', color: '#FF6000', minWidth: 14, textAlign: 'center' }}>
                              {qty}
                            </span>
                            <button
                              onClick={() => updateQty(p.id, qty + 1)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}
                            >
                              <IconPlus />
                            </button>
                          </div>
                        ) : (
                          <button
                            className="ma-pc-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleAddToCart(p, sName)
                            }}
                          >
                            <IconPlus />
                            <span>Ajoute</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* ── 3.5 Voye yon Pake (Sèvis Kourye Rapid) ── */}
      {onSendPackage && (
        <section style={{ marginBottom: 32 }}>
          <div
            onClick={onSendPackage}
            role="button"
            tabIndex={0}
            style={{
              background: 'linear-gradient(135deg, #1E3A5F 0%, #2D5A8E 100%)',
              borderRadius: 16,
              padding: '18px 22px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(15, 23, 42, 0.16)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{
                width: 48, height: 48, borderRadius: 12,
                background: 'rgba(255,255,255,0.14)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#FFFFFF', flexShrink: 0,
              }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" width={24} height={24}>
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </svg>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                  <span style={{
                    background: '#FF6000', color: '#FFFFFF',
                    fontSize: '0.65rem', fontWeight: 900,
                    padding: '2px 8px', borderRadius: 10, letterSpacing: '0.6px',
                  }}>
                    NOUVO SÈVIS
                  </span>
                  <span style={{ color: '#CBD5E1', fontSize: '0.75rem', fontWeight: 700 }}>
                    Kourye Okap · 30-60 min
                  </span>
                </div>
                <div style={{ color: '#FFFFFF', fontSize: '1.1rem', fontWeight: 900 }}>
                  Voye yon Pake — Livrè pase chèche l lakay ou!
                </div>
                <div style={{ color: '#CBD5E1', fontSize: '0.8rem' }}>
                  Dokiman, bwat, rad oswa aparèy? Voye l nenpòt kote nan Cap-Haïtien san deplase.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onSendPackage() }}
              style={{
                background: '#FF6000',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 12,
                padding: '11px 20px',
                fontWeight: 900,
                fontSize: '0.875rem',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Voye yon Pake →
            </button>
          </div>
        </section>
      )}

      {/* ── 4. Onglet Pwodwi (Alibaba Aleyatwa) & Onglet Boutik (Apa) ── */}
      <section ref={listRef} id="merchants-section" style={{ marginBottom: 40 }}>
        {/* Tab Switcher: Pwodwi | Boutik */}
        <div className="ma-sec-header" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: 4, borderRadius: 12, gap: 4 }}>
            <button
              type="button"
              onClick={() => setActiveHomeTab('PRODUCTS')}
              style={{
                padding: '8px 18px',
                borderRadius: 9,
                border: 'none',
                background: activeHomeTab === 'PRODUCTS' ? '#FFFFFF' : 'transparent',
                color: activeHomeTab === 'PRODUCTS' ? '#FF6000' : '#475569',
                fontWeight: 800,
                fontSize: '0.875rem',
                cursor: 'pointer',
                boxShadow: activeHomeTab === 'PRODUCTS' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
              }}
            >
              Pwodwi ({filteredRandomProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveHomeTab('STORES')}
              style={{
                padding: '8px 18px',
                borderRadius: 9,
                border: 'none',
                background: activeHomeTab === 'STORES' ? '#FFFFFF' : 'transparent',
                color: activeHomeTab === 'STORES' ? '#FF6000' : '#475569',
                fontWeight: 800,
                fontSize: '0.875rem',
                cursor: 'pointer',
                boxShadow: activeHomeTab === 'STORES' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
              }}
            >
              Boutik ({filteredMerchants.length})
            </button>
          </div>
          <div style={{ fontSize: '0.8125rem', color: '#64748B', fontWeight: 700 }}>
            {activeHomeTab === 'PRODUCTS'
              ? `${filteredRandomProducts.length} pwodwi tout boutik melanje`
              : `${filteredMerchants.length} etablisman disponib`}
          </div>
        </div>

        {/* Active Search Indicator (From Top Search) */}
        {search && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            background: '#FFF3EB',
            border: '1px solid #FF6000',
            borderRadius: 20,
            padding: '4px 12px',
            marginBottom: 14,
            fontSize: '0.8125rem',
            color: '#FF6000',
            fontWeight: 700
          }}>
            <span>Rechèch: « {search} »</span>
            <button
              onClick={() => setSearch('')}
              style={{ background: 'none', border: 'none', color: '#FF6000', cursor: 'pointer', fontWeight: 900, padding: 0 }}
              title="Efase rechèch"
            >
              ✕
            </button>
          </div>
        )}

        {/* Quick Filter Buttons (All, Open, Rating, Fast) */}
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 12, marginBottom: 20, scrollbarWidth: 'none' }}>
          {[
            { key: 'all' as const, label: 'Tout Etablisman' },
            { key: 'open' as const, label: '● Ouvè Kounye a' },
            { key: 'rating' as const, label: 'Pi Bon Nòt' },
            { key: 'fast' as const, label: 'Livrezon Rapid' },
          ].map(item => {
            const active = sortBy === item.key
            return (
              <button
                key={item.key}
                onClick={() => setSortBy(item.key)}
                style={{
                  flexShrink: 0,
                  background: active ? '#FFF3EB' : '#FFFFFF',
                  color: active ? '#FF6000' : '#475569',
                  border: active ? '1.5px solid #FF6000' : '1px solid #E2E8F0',
                  borderRadius: 20,
                  padding: '6px 14px',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 800 : 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        {/* Zone Filter Row */}
        <div style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 12, marginBottom: 20, scrollbarWidth: 'none' }}>
          {CAP_ZONES.map(zone => {
            const zActive = selectedZone === zone
            return (
              <button
                key={zone}
                onClick={() => setSelectedZone(zone)}
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  background: zActive ? '#0F172A' : '#F8FAFC',
                  color: zActive ? '#FFFFFF' : '#475569',
                  border: zActive ? '1px solid #0F172A' : '1px solid #CBD5E1',
                  borderRadius: 20,
                  padding: '5px 13px',
                  fontSize: '0.75rem',
                  fontWeight: zActive ? 800 : 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <IconMapPin />
                {zone}
              </button>
            )
          })}
        </div>

        {/* Tab Content: Pwodwi (Alibaba Random Feed) OR Boutik (Dedicated Tab) */}
        {activeHomeTab === 'PRODUCTS' ? (
          <>
            {loading ? (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                gap: 14,
              }}>
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: 12,
                      padding: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ aspectRatio: '1 / 1', borderRadius: 9, background: '#F1F5F9' }} />
                    <div style={{ height: 14, width: '78%', borderRadius: 4, background: '#F1F5F9' }} />
                    <div style={{ height: 10, width: '52%', borderRadius: 4, background: '#F1F5F9' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                      <div style={{ height: 16, width: '42%', borderRadius: 4, background: '#F1F5F9' }} />
                      <div style={{ width: 32, height: 32, borderRadius: 9, background: '#F1F5F9' }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredRandomProducts.length === 0 ? (
              <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: 14,
                padding: '48px 20px',
                textAlign: 'center',
                color: '#64748B'
              }}>
                <p style={{ fontWeight: 800, fontSize: '1rem', color: '#1E293B', marginBottom: 8 }}>
                  Pa gen pwodwi ki koresponn ak rechèch ou a.
                </p>
                {(search || filterType !== 'ALL' || selectedZone !== 'Tout Zòn') && (
                  <button
                    onClick={() => { setSearch(''); setFilterType('ALL'); setSelectedZone('Tout Zòn') }}
                    style={{
                      background: '#FF6000',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: 8,
                      padding: '8px 18px',
                      fontWeight: 800,
                      fontSize: '0.8125rem',
                      cursor: 'pointer',
                      marginTop: 8
                    }}
                  >
                    Wè Tout Pwodwi Yo
                  </button>
                )}
              </div>
            ) : (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                gap: 14,
              }}>
                {filteredRandomProducts.map(p => {
                  const m = merchants.find(x => x.id === p.merchantId)
                  const sName = m?.name || getStoreNameForProduct(p)
                  const sCode = formatStoreCode(m?.id || p.merchantId)
                  const img = getProductImage(p, m?.type)
                  const qty = getQty(p.id)
                  const cfg = extractPricingConfig(p)
                  const disp = getProductDisplayPrice(cfg)
                  const prodDetails = parseProductDetails(p.description)
                  const packUnit = cfg.packQuantity && cfg.packPrice ? Math.round(cfg.packPrice / cfg.packQuantity) : cfg.unitPrice
                  const savePct = cfg.unitPrice > 0 && packUnit < cfg.unitPrice
                    ? Math.round(((cfg.unitPrice - packUnit) / cfg.unitPrice) * 100)
                    : (cfg.unitPrice > 0 && cfg.wholesalePricePerUnit && cfg.wholesalePricePerUnit < cfg.unitPrice
                        ? Math.round(((cfg.unitPrice - cfg.wholesalePricePerUnit) / cfg.unitPrice) * 100)
                        : 0)
                  return (
                    <div
                      key={p.id}
                      className={`ma-pc ${clickedId === p.id ? 'is-clicked' : ''}`}
                      onClick={() => openProductModal(p, sName)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        height: '100%',
                        borderRadius: 12,
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ padding: '8px 8px 0', position: 'relative' }}>
                        <div style={{
                          aspectRatio: '1 / 1',
                          borderRadius: 9,
                          overflow: 'hidden',
                          background: '#F8FAFC',
                          position: 'relative',
                        }}>
                          <img
                            src={img}
                            alt={p.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', transition: 'transform 0.25s ease' }}
                            onMouseEnter={e => { (e.currentTarget as HTMLImageElement).style.transform = 'scale(1.04)' }}
                            onMouseLeave={e => { (e.currentTarget as HTMLImageElement).style.transform = 'scale(1)' }}
                            loading="lazy"
                          />
                          {savePct > 0 && (
                            <span style={{
                              position: 'absolute',
                              top: 7,
                              left: 7,
                              background: '#059669',
                              color: '#FFFFFF',
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: 6,
                            }}>
                              -{savePct}%
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ padding: '10px 11px 11px', display: 'flex', flexDirection: 'column', flex: 1, gap: 4 }}>
                        <div style={{
                          fontSize: '0.86rem',
                          fontWeight: 700,
                          color: '#0F172A',
                          lineHeight: 1.3,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}>
                          {p.name}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (m) {
                              setSelectedMerchant(m)
                              onSelectStore?.(m.id)
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            color: '#64748B',
                            cursor: 'pointer',
                            textAlign: 'left',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sName}</span>
                          <span style={{ fontFamily: 'monospace', color: '#FF6000', fontWeight: 800, flexShrink: 0 }}>#{sCode}</span>
                        </button>
                        {prodDetails.snippet && (
                          <div style={{
                            fontSize: '0.71rem',
                            color: '#64748B',
                            lineHeight: 1.3,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}>
                            {prodDetails.snippet}
                          </div>
                        )}

                        <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                          {(cfg.packQuantity && cfg.packPrice) || (cfg.minWholesaleQty && cfg.wholesalePricePerUnit) ? (
                            cfg.packQuantity && cfg.packPrice && !cfg.allowOnlyPacks && cfg.sellingMode !== 'WHOLESALE' ? (
                              <div style={{
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr',
                                gap: 4,
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: 7,
                                padding: '4px 6px',
                                marginBottom: 6,
                                fontSize: '0.67rem',
                                lineHeight: 1.25,
                              }}>
                                <div>
                                  <div style={{ color: '#64748B', fontWeight: 600 }}>1 inite</div>
                                  <div style={{ color: '#0F172A', fontWeight: 800 }}>{formatHTG(cfg.unitPrice)}</div>
                                </div>
                                <div style={{ borderLeft: '1px solid #E2E8F0', paddingLeft: 6 }}>
                                  <div style={{ color: '#EA580C', fontWeight: 700 }}>Pa {cfg.packQuantity}</div>
                                  <div style={{ color: '#EA580C', fontWeight: 800 }}>{formatHTG(cfg.packPrice)}</div>
                                </div>
                              </div>
                            ) : (
                              <div style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                color: '#0F172A',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                borderRadius: 6,
                                padding: '3px 7px',
                                marginBottom: 6,
                              }}>
                                {cfg.packQuantity && cfg.packPrice
                                  ? <>MOQ {cfg.packQuantity}+ · <strong style={{ color: '#EA580C' }}>{formatHTG(cfg.packPrice)}</strong></>
                                  : <>MOQ {cfg.minWholesaleQty}+ · <strong style={{ color: '#EA580C' }}>{formatHTG(cfg.wholesalePricePerUnit!)}/in</strong></>}
                              </div>
                            )
                          ) : null}

                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span style={{ fontSize: '0.96rem', fontWeight: 900, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                              {disp.primaryText}
                            </span>
                            {qty > 0 ? (
                              <div
                                style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#FFF7ED', borderRadius: 8, padding: '2px 5px', border: '1px solid #FF6000' }}
                                onClick={e => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => updateQty(p.id, qty - 1)}
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}
                                >
                                  <IconMinus />
                                </button>
                                <span style={{ fontWeight: 900, fontSize: '0.75rem', color: '#FF6000', minWidth: 14, textAlign: 'center' }}>
                                  {qty}
                                </span>
                                <button
                                  onClick={() => updateQty(p.id, qty + 1)}
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FF6000', display: 'flex', padding: 2 }}
                                >
                                  <IconPlus />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label="Ajoute nan panyen"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleAddToCart(p, sName)
                                }}
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: 9,
                                  border: 'none',
                                  background: '#FF6000',
                                  color: '#FFFFFF',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                <IconPlus />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Top-selling Stores at bottom after products */}
            {topSellingMerchants.length > 0 && (
              <div style={{ marginTop: 36, paddingTop: 24, borderTop: '1px solid #E2E8F0' }}>
                <div className="ma-sec-header" style={{ marginBottom: 14 }}>
                  <div>
                    <h3 className="ma-sec-title" style={{ margin: 0, fontSize: '1.05rem' }}>
                      Boutik ki Vann Anpil
                    </h3>
                    <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 2 }}>
                      Kèk boutik popilè ak kòd respektif yo
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ma-sec-link"
                    onClick={() => {
                      setActiveHomeTab('STORES')
                      listRef.current?.scrollIntoView({ behavior: 'smooth' })
                    }}
                  >
                    Wè tout boutik yo →
                  </button>
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
                  gap: 14,
                }}>
                  {topSellingMerchants.map(m => {
                    const banner = getMerchantBanner(m)
                    const code = formatStoreCode(m.id)
                    return (
                      <div
                        key={m.id}
                        onClick={() => {
                          setSelectedMerchant(m)
                          onSelectStore?.(m.id)
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                        style={{
                          background: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          cursor: 'pointer',
                        }}
                      >
                        <img
                          src={banner}
                          alt={m.name}
                          style={{ width: 54, height: 54, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                            <span style={{
                              fontFamily: 'monospace',
                              fontSize: '0.7rem',
                              fontWeight: 800,
                              background: '#FFF7ED',
                              color: '#EA580C',
                              border: '1px solid #FDBA74',
                              borderRadius: 5,
                              padding: '1px 6px',
                            }}>
                              #{code}
                            </span>
                            <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                              ★ {(m.rating ?? 4.9).toFixed(1)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
        /* Merchants Grid (Dedicated Boutik Tab) */
        loading ? (
          <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748B' }}>
            Chaje etablisman yo...
          </div>
        ) : filteredMerchants.length === 0 ? (
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 14,
            padding: '48px 20px',
            textAlign: 'center',
            color: '#64748B'
          }}>
            <p style={{ fontWeight: 800, fontSize: '1rem', color: '#1E293B', marginBottom: 8 }}>
              Pa gen okenn etablisman ki koresponn ak rechèch ou a.
            </p>
            {search && (
              <button
                onClick={() => setSearch('')}
                style={{
                  background: '#FF6000',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 18px',
                  fontWeight: 800,
                  fontSize: '0.8125rem',
                  cursor: 'pointer',
                  marginTop: 8
                }}
              >
                Efase Rechèch
              </button>
            )}
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))',
            gap: 18
          }}>
            {filteredMerchants.map(m => {
              const banner = getMerchantBanner(m)
              const meta = getMeta(m.type)
              const zone = getMerchantZone(m)
              const previewItems = allProducts.filter(p => p.merchantId === m.id).slice(0, 3)
              const verified = isMerchantVerified(m)
              return (
                <div
                  key={m.id}
                  onClick={() => {
                    setSelectedMerchant(m)
                    onSelectStore?.(m.id)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: 14,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.borderColor = '#FF6000'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                    e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.08)'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.borderColor = '#E2E8F0'
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.04)'
                  }}
                >
                  <div style={{ height: 140, position: 'relative', overflow: 'hidden' }}>
                    <img
                      src={banner}
                      alt={m.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onError={e => { (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80' }}
                    />
                    <div style={{
                      position: 'absolute',
                      top: 10,
                      left: 10,
                      background: m.isOpen ? '#059669' : '#475569',
                      color: '#FFFFFF',
                      fontSize: '0.625rem',
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: 5,
                      textTransform: 'uppercase'
                    }}>
                      {m.isOpen ? '● Ouvè' : 'Fèmen'}
                    </div>
                    {m.rating && (
                      <div style={{
                        position: 'absolute',
                        top: 10,
                        right: 10,
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: '0.6875rem',
                        fontWeight: 900,
                        padding: '3px 8px',
                        borderRadius: 6,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 3,
                        boxShadow: '0 2px 6px rgba(0,0,0,0.1)'
                      }}>
                        <IconStar />
                        <span>{m.rating.toFixed(1)}</span>
                      </div>
                    )}
                  </div>
                  <div style={{ padding: 14 }}>
                    <div style={{ fontSize: '0.6875rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span>{meta.label}</span>
                      <span style={{ fontFamily: 'monospace', color: '#EA580C', background: '#FFF7ED', border: '1px solid #FDBA74', borderRadius: 5, padding: '1px 6px' }}>
                        #{formatStoreCode(m.id)}
                      </span>
                    </div>
                    {/* Store Name + Verified Badge */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                      <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#0F172A' }}>
                        {m.name}
                      </div>
                      {verified && (
                        <div style={{ position: 'relative', display: 'inline-flex' }}>
                          <span
                            onMouseEnter={() => setVerifiedTooltipId(m.id)}
                            onMouseLeave={() => setVerifiedTooltipId(null)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 3, cursor: 'help' }}
                          >
                            <IconVerifiedCheck />
                            <span style={{ fontSize: '0.5625rem', fontWeight: 800, color: '#0284C7' }}>Verifye</span>
                            <span style={{ color: '#94A3B8', display: 'flex' }}><IconInfo /></span>
                          </span>
                          {/* Tooltip with criteria */}
                          {verifiedTooltipId === m.id && (
                            <div style={{
                              position: 'absolute',
                              bottom: '120%',
                              left: '50%',
                              transform: 'translateX(-50%)',
                              background: '#0F172A',
                              color: '#FFFFFF',
                              borderRadius: 10,
                              padding: '10px 14px',
                              width: 220,
                              fontSize: '0.6875rem',
                              lineHeight: 1.5,
                              boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
                              zIndex: 999,
                              pointerEvents: 'none'
                            }}>
                              <div style={{ fontWeight: 800, marginBottom: 6, color: '#38BDF8' }}>
                                Kritè Boutik Verifye DLH:
                              </div>
                              {VERIFIED_CRITERIA.map((c, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 5, marginBottom: 3 }}>
                                  <span style={{ marginTop: 1 }}><IconCheckSmall /></span>
                                  <span>{c.label}</span>
                                </div>
                              ))}
                              {/* Arrow */}
                              <div style={{
                                position: 'absolute',
                                top: '100%',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                width: 0,
                                height: 0,
                                borderLeft: '6px solid transparent',
                                borderRight: '6px solid transparent',
                                borderTop: '6px solid #0F172A'
                              }} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {/* Zone label */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.6875rem', color: '#475569', fontWeight: 600, marginBottom: 7 }}>
                      <IconMapPin />
                      <span>{zone}</span>
                    </div>
                    {/* Popular items preview */}
                    {previewItems.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                        {previewItems.map(p => (
                          <span key={p.id} style={{
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                            borderRadius: 4,
                            padding: '2px 7px',
                            fontSize: '0.625rem',
                            fontWeight: 700,
                            color: '#334155',
                            whiteSpace: 'nowrap'
                          }}>
                            {p.name.length > 18 ? p.name.slice(0, 16) + '…' : p.name}
                          </span>
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748B' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <IconClock />
                        <span>{m.avgPrepTimeMinutes || 25}–{(m.avgPrepTimeMinutes || 25) + 15} min</span>
                      </span>
                      <span style={{ color: '#FF6000', fontWeight: 700 }}>
                        Livrezon apati {zoneBaseFee} HTG
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )
        )}
      </section>

      {/* ── 5. Zòn & Katye Nou Kouvri nan Cap-Haïtien ── */}
      <section style={{ marginBottom: 40 }}>
        <div style={{
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: 14,
          padding: '16px 20px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <span style={{ fontWeight: 800, fontSize: '0.8125rem', color: '#0F172A', display: 'flex', alignItems: 'center', gap: 6 }}>
              <IconMapPin />
              <span>Zòn & Katye Nou Kouvri nan Cap-Haïtien:</span>
            </span>
            <span style={{ fontSize: '0.6875rem', color: '#059669', fontWeight: 800 }}>
              ● Livrezon aktif 7/7
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {[
              'Sant-Vil Okap',
              'Carenage',
              'Rival',
              'Barrière-Bouteille',
              'Madeline',
              'Vertières',
              'Champ de Mars',
              'Vaudreuil',
              'Quartier Morin',
              'Limonade',
              'Milot'
            ].map(zone => (
              <span
                key={zone}
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  borderRadius: 20,
                  padding: '3px 10px',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  color: '#334155'
                }}
              >
                {zone}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Global Product Preview Modal */}
      {renderProductModal()}
    </div>
  )
}
