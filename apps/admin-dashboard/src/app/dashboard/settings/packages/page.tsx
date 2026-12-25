'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

interface StreetEntry {
  name: string;
  lat: number;
  lng: number;
}

interface ZoneStreetData {
  display: string;
  streets: StreetEntry[];
}

interface PackagePricingConfig {
  service_fee_htg: number;
  per_km_rate_htg: number;
  min_delivery_fee_htg?: number;
  pricing_mode: 'zone_flat' | 'per_km' | 'zone_plus_km';
  size_surcharges: Record<string, number>;
  zone_base_fees: Record<string, number>;
  distance_overrides: Record<string, number>;
  custom_route_prices?: Record<string, number>;
  zone_route_distances?: Record<string, number>;
  zone_route_prices?: Record<string, number>;
}

const DEFAULT_PRICING: PackagePricingConfig = {
  service_fee_htg: 50,
  per_km_rate_htg: 25,
  min_delivery_fee_htg: 100,
  pricing_mode: 'zone_flat',
  size_surcharges: { SMALL: 0, MEDIUM: 75, FRAGILE: 150, LARGE: 225 },
  zone_base_fees: {
    'Sant Vil': 475,
    'CarÃ©nage / MoralÃ¨s': 160,
    'Haut du Cap': 160,
    'VertiÃ¨res': 160,
    'Vaudreuil': 200,
    'Petite-Anse / CitÃ© Lescot': 220,
    'Madan Kolo': 250,
    'Bande du Nord': 300,
    'Labadie': 400,
  },
  distance_overrides: {},
  custom_route_prices: {},
  zone_route_distances: {},
  zone_route_prices: {},
};

const SIZE_LABELS: Record<string, string> = {
  SMALL: 'Ti Pake (SMALL)',
  MEDIUM: 'Pake Mwayen (MEDIUM)',
  FRAGILE: 'ObjÃ¨ Frajil (FRAGILE)',
  LARGE: 'Gwo Pake / KÃ¨s (LARGE)',
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function PackageSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'pricing' | 'streets' | 'routes'>('pricing');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [pricing, setPricing] = useState<PackagePricingConfig>(DEFAULT_PRICING);
  const [zoneStreets, setZoneStreets] = useState<Record<string, ZoneStreetData>>({});
  const [selectedZone, setSelectedZone] = useState<string>('Sant Vil');

  // New zone form
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneFee, setNewZoneFee] = useState('250');

  // New street form
  const [newStreetName, setNewStreetName] = useState('');
  const [newStreetLat, setNewStreetLat] = useState('19.7650');
  const [newStreetLng, setNewStreetLng] = useState('-72.1950');
  const [streetFilter, setStreetFilter] = useState('');

  // Zone-to-Zone comparison calculator
  const [zonePairFrom, setZonePairFrom] = useState('Sant Vil');
  const [zonePairTo, setZonePairTo] = useState('Haut du Cap');
  const [zonePairKm, setZonePairKm] = useState('');
  const [zonePairPrice, setZonePairPrice] = useState('');

  // Route override calculator
  const [routeFromZone, setRouteFromZone] = useState('Sant Vil');
  const [routeFromStreet, setRouteFromStreet] = useState('');
  const [routeToZone, setRouteToZone] = useState('Sant Vil');
  const [routeToStreet, setRouteToStreet] = useState('');
  const [routeCustomKm, setRouteCustomKm] = useState('');
  const [routeCustomPrice, setRouteCustomPrice] = useState('');

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('platform_settings')
        .select('key, value')
        .in('key', ['package_pricing_config', 'package_zone_streets']);

      if (error) throw error;

      for (const row of data || []) {
        const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
        if (row.key === 'package_pricing_config' && val) {
          setPricing({
            ...DEFAULT_PRICING,
            ...val,
            size_surcharges: { ...DEFAULT_PRICING.size_surcharges, ...(val.size_surcharges || {}) },
            zone_base_fees:
              val.zone_base_fees && Object.keys(val.zone_base_fees).length > 0
                ? val.zone_base_fees
                : DEFAULT_PRICING.zone_base_fees,
            distance_overrides: val.distance_overrides || {},
            custom_route_prices: val.custom_route_prices || {},
            zone_route_distances: val.zone_route_distances || {},
            zone_route_prices: val.zone_route_prices || {},
          });
        }
        if (row.key === 'package_zone_streets' && val) {
          setZoneStreets(val);
          const keys = Object.keys(val);
          if (keys.length > 0) {
            setSelectedZone(keys[0]);
            setRouteFromZone(keys[0]);
            setRouteToZone(keys[0]);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load package settings:', err);
      notify('ErÃ¨ pandan chajman paramÃ¨t yo.', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function saveAll() {
    setSaving(true);
    try {
      const { error: err1 } = await supabase
        .from('platform_settings')
        .upsert(
          { key: 'package_pricing_config', value: pricing },
          { onConflict: 'key' }
        );
      if (err1) throw err1;

      const { error: err2 } = await supabase
        .from('platform_settings')
        .upsert(
          { key: 'package_zone_streets', value: zoneStreets },
          { onConflict: 'key' }
        );
      if (err2) throw err2;

      notify('ParamÃ¨t pake ak zÃ²n yo anrejistre avÃ¨k siksÃ¨!', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ErÃ¨ pandan anrejistreman.';
      notify(msg, 'error');
    } finally {
      setSaving(false);
    }
  }

  function addZone() {
    const name = newZoneName.trim();
    const fee = Number(newZoneFee) || 200;
    if (!name) return;
    setPricing(prev => ({
      ...prev,
      zone_base_fees: { ...prev.zone_base_fees, [name]: fee },
    }));
    setZoneStreets(prev => ({
      ...prev,
      [name]: prev[name] || { display: name, streets: [] },
    }));
    setSelectedZone(name);
    setNewZoneName('');
  }

  function addStreet() {
    const name = newStreetName.trim();
    if (!name || !selectedZone) return;
    const lat = Number(newStreetLat) || 19.765;
    const lng = Number(newStreetLng) || -72.195;
    setZoneStreets(prev => {
      const current = prev[selectedZone] || { display: selectedZone, streets: [] };
      if (current.streets.some(s => s.name.toLowerCase() === name.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        [selectedZone]: {
          ...current,
          streets: [...current.streets, { name, lat, lng }],
        },
      };
    });
    setNewStreetName('');
  }

  function removeStreet(zone: string, streetName: string) {
    setZoneStreets(prev => {
      const current = prev[zone];
      if (!current) return prev;
      return {
        ...prev,
        [zone]: {
          ...current,
          streets: current.streets.filter(s => s.name !== streetName),
        },
      };
    });
  }

  function addZonePairOverride() {
    const fromZ = zonePairFrom.trim();
    const toZ = zonePairTo.trim();
    if (!fromZ || !toZ) {
      notify('Chwazi oswa ekri toude zÃ²n yo anvan.', 'error');
      return;
    }
    const kmVal = Number(zonePairKm);
    const priceVal = Number(zonePairPrice);
    if ((zonePairKm.trim() === '' || Number.isNaN(kmVal)) && (zonePairPrice.trim() === '' || Number.isNaN(priceVal))) {
      notify('Antre omwen yon distans (km) oswa yon pri fiks (HTG).', 'error');
      return;
    }
    const key = `${fromZ}|${toZ}`;
    setPricing(prev => {
      const nextZones = { ...prev.zone_base_fees };
      if (nextZones[fromZ] === undefined) nextZones[fromZ] = !Number.isNaN(priceVal) && zonePairPrice.trim() !== '' ? priceVal : 250;
      if (nextZones[toZ] === undefined) nextZones[toZ] = !Number.isNaN(priceVal) && zonePairPrice.trim() !== '' ? priceVal : 250;
      return {
        ...prev,
        zone_base_fees: nextZones,
        zone_route_distances:
          !Number.isNaN(kmVal) && zonePairKm.trim() !== ''
            ? { ...(prev.zone_route_distances || {}), [key]: kmVal }
            : prev.zone_route_distances,
        zone_route_prices:
          !Number.isNaN(priceVal) && zonePairPrice.trim() !== ''
            ? { ...(prev.zone_route_prices || {}), [key]: priceVal }
            : prev.zone_route_prices,
      };
    });
    setZonePairKm('');
    setZonePairPrice('');
    notify('Konparezon zÃ²n lan ajoute! Klike "Anrejistre Tout ParamÃ¨t yo" pou sove l.');
  }

  function addRouteOverride() {
    if (!routeFromStreet || !routeToStreet) {
      notify('Chwazi toude ri yo anvan.', 'error');
      return;
    }
    const key = `${routeFromStreet}|${routeToStreet}`;
    const kmVal = Number(routeCustomKm);
    const priceVal = Number(routeCustomPrice);

    setPricing(prev => ({
      ...prev,
      distance_overrides:
        !Number.isNaN(kmVal) && routeCustomKm.trim() !== ''
          ? { ...prev.distance_overrides, [key]: kmVal }
          : prev.distance_overrides,
      custom_route_prices:
        !Number.isNaN(priceVal) && routeCustomPrice.trim() !== ''
          ? { ...(prev.custom_route_prices || {}), [key]: priceVal }
          : prev.custom_route_prices,
    }));
    setRouteCustomKm('');
    setRouteCustomPrice('');
    notify('Distans / pri wout la ajoute! Klike "Anrejistre Tout" pou sove l.');
  }

  const fromStreets = zoneStreets[routeFromZone]?.streets || [];
  const toStreets = zoneStreets[routeToZone]?.streets || [];
  const fromObj = fromStreets.find(s => s.name === routeFromStreet);
  const toObj = toStreets.find(s => s.name === routeToStreet);
  const estimatedKm =
    fromObj && toObj ? haversineKm(fromObj.lat, fromObj.lng, toObj.lat, toObj.lng) : null;

  const currentZoneStreets = (zoneStreets[selectedZone]?.streets || []).filter(s =>
    s.name.toLowerCase().includes(streetFilter.toLowerCase())
  );

  if (loading) {
    return (
      <div style={{ padding: 32, color: 'var(--text-secondary)' }}>
        Ap chaje paramÃ¨t koli yo...
      </div>
    );
  }

  return (
    <div style={{ padding: '24px 28px', maxWidth: 1120, margin: '0 auto' }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 20,
            right: 24,
            zIndex: 9999,
            padding: '12px 18px',
            borderRadius: 10,
            background: toast.type === 'success' ? '#059669' : '#DC2626',
            color: '#FFF',
            fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
          marginBottom: 22,
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 900, margin: 0 }}>
            ParamÃ¨t Koli, ZÃ²n &amp; Distans (Km)
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', margin: '4px 0 0' }}>
            Fikse pri koli endepandan yo, jere lis ri/katye pa zÃ²n, epi kalkile distans km pou fikse pri.
          </p>
        </div>

        <button
          onClick={saveAll}
          disabled={saving}
          style={{
            background: '#4F46E5',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: 10,
            padding: '11px 22px',
            fontWeight: 800,
            fontSize: '0.9rem',
            cursor: saving ? 'not-allowed' : 'pointer',
            opacity: saving ? 0.7 : 1,
          }}
        >
          {saving ? 'Ap anrejistre...' : 'ðŸ’¾ Anrejistre Tout Chanjman'}
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { id: 'pricing', label: 'ðŸ’° Tarif Koli & ZÃ²n' },
          { id: 'streets', label: 'ðŸ—ºï¸ Ri, Katye & Ruelle' },
          { id: 'routes', label: 'ðŸ“ Kalkil Km & Pri Ant 2 Ri' },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as 'pricing' | 'streets' | 'routes')}
            style={{
              padding: '9px 16px',
              borderRadius: 10,
              border: activeTab === tab.id ? '2px solid #4F46E5' : '1px solid var(--border)',
              background: activeTab === tab.id ? 'rgba(79, 70, 229,0.12)' : 'var(--bg-card)',
              color: activeTab === tab.id ? '#4F46E5' : 'var(--text-primary)',
              fontWeight: 800,
              fontSize: '0.86rem',
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Pricing */}
      {activeTab === 'pricing' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
          {/* Global params */}
          <div className="card" style={{ padding: 20, borderRadius: 14 }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 14px' }}>
              ParamÃ¨t Jeneral Kourye
            </h2>

            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}>
              MÃ²d Kalkil Pri Livrezon
            </label>
            <select
              value={pricing.pricing_mode}
              onChange={e =>
                setPricing(prev => ({
                  ...prev,
                  pricing_mode: e.target.value as PackagePricingConfig['pricing_mode'],
                }))
              }
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', marginBottom: 14, background: 'var(--bg-main)', color: 'var(--text-primary)' }}
            >
              <option value="zone_flat">Tarif pa ZÃ²n (Menm zÃ²n abÃ²dab, chanje zÃ²n + km &gt; 2km)</option>
              <option value="per_km">Kalkil pa KilomÃ¨t (Km Ã— Tarif/km)</option>
              <option value="zone_plus_km">Tarif ZÃ²n + Sipleman pa Km</option>
            </select>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: 4 }}>
                  FrÃ¨ SÃ¨vis PlatfÃ²m (HTG)
                </label>
                <input
                  type="number"
                  value={pricing.service_fee_htg}
                  onChange={e => setPricing(prev => ({ ...prev, service_fee_htg: Number(e.target.value) || 0 }))}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: 4 }}>
                  Tarif pa Km (HTG/km)
                </label>
                <input
                  type="number"
                  value={pricing.per_km_rate_htg}
                  onChange={e => setPricing(prev => ({ ...prev, per_km_rate_htg: Number(e.target.value) || 0 }))}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                />
              </div>
            </div>

            <div style={{ marginBottom: 18 }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: 4 }}>
                Tarif MinimÃ²m Livrezon (pou mÃ²d Km, HTG)
              </label>
              <input
                type="number"
                value={pricing.min_delivery_fee_htg ?? 100}
                onChange={e => setPricing(prev => ({ ...prev, min_delivery_fee_htg: Number(e.target.value) || 0 }))}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
            </div>

            <h3 style={{ fontSize: '0.92rem', fontWeight: 800, margin: '0 0 10px' }}>
              Sipleman pa GwosÃ¨ Pake (HTG)
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Object.entries(pricing.size_surcharges).map(([code, val]) => (
                <div key={code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>{SIZE_LABELS[code] || code}</span>
                  <input
                    type="number"
                    value={val}
                    onChange={e =>
                      setPricing(prev => ({
                        ...prev,
                        size_surcharges: { ...prev.size_surcharges, [code]: Number(e.target.value) || 0 },
                      }))
                    }
                    style={{ width: 110, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', textAlign: 'right', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Zone Base Fees */}
          <div className="card" style={{ padding: 20, borderRadius: 14 }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 14px' }}>
              Tarif Baz pa ZÃ²n (HTG)
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              {Object.entries(pricing.zone_base_fees).map(([zone, fee]) => (
                <div key={zone} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.86rem', fontWeight: 700, flex: 1 }}>{zone}</span>
                  <input
                    type="number"
                    value={fee}
                    onChange={e =>
                      setPricing(prev => ({
                        ...prev,
                        zone_base_fees: { ...prev.zone_base_fees, [zone]: Number(e.target.value) || 0 },
                      }))
                    }
                    style={{ width: 110, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', textAlign: 'right', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                  />
                  <button
                    onClick={() =>
                      setPricing(prev => {
                        const copy = { ...prev.zone_base_fees };
                        delete copy[zone];
                        return { ...prev, zone_base_fees: copy };
                      })
                    }
                    title="Efase zÃ²n"
                    style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontWeight: 800 }}
                  >
                    âœ•
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <input
                type="text"
                placeholder="Nouvo zÃ²n..."
                value={newZoneName}
                onChange={e => setNewZoneName(e.target.value)}
                style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
              <input
                type="number"
                placeholder="Pri"
                value={newZoneFee}
                onChange={e => setNewZoneFee(e.target.value)}
                style={{ width: 85, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
              <button
                onClick={addZone}
                style={{ background: '#0F172A', color: '#FFF', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 700, cursor: 'pointer' }}
              >
                + Ajoute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Zone Streets */}
      {activeTab === 'streets' && (
        <div className="card" style={{ padding: 20, borderRadius: 14 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Chwazi ZÃ²n / Seksyon</label>
              <select
                value={selectedZone}
                onChange={e => setSelectedZone(e.target.value)}
                style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid var(--border)', fontWeight: 700, background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              >
                {Object.keys(zoneStreets).map(z => (
                  <option key={z} value={z}>
                    {z} ({zoneStreets[z]?.streets?.length || 0} ri)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ flex: 1, minWidth: 200 }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>ChÃ¨che nan lis ri yo</label>
              <input
                type="text"
                placeholder="Filtre pa non ri, katye, ruelle..."
                value={streetFilter}
                onChange={e => setStreetFilter(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          {/* Add Street Form */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18, padding: 12, borderRadius: 10, background: 'var(--bg-main)' }}>
            <input
              type="text"
              placeholder="Non ri / katye / ruelle (egz: Rue 20 A, Ruelle ZÃ¨bre...)"
              value={newStreetName}
              onChange={e => setNewStreetName(e.target.value)}
              style={{ flex: 2, minWidth: 220, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              placeholder="Lat"
              value={newStreetLat}
              onChange={e => setNewStreetLat(e.target.value)}
              style={{ width: 105, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              placeholder="Lng"
              value={newStreetLng}
              onChange={e => setNewStreetLng(e.target.value)}
              style={{ width: 105, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
            <button
              onClick={addStreet}
              style={{ background: '#4F46E5', color: '#FFF', border: 'none', borderRadius: 8, padding: '8px 16px', fontWeight: 800, cursor: 'pointer' }}
            >
              + Ajoute Ri
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
            {currentZoneStreets.map(st => (
              <div
                key={st.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{st.name}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                    {st.lat.toFixed(4)}, {st.lng.toFixed(4)}
                  </div>
                </div>
                <button
                  onClick={() => removeStreet(selectedZone, st.name)}
                  style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontWeight: 800 }}
                >
                  âœ•
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Zone-to-Zone & Street-to-Street Distance & Price Calculator */}
      {activeTab === 'routes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Zone-to-Zone Comparison Card */}
          <div className="card" style={{ padding: 20, borderRadius: 14 }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 6px' }}>
              Konpare 2 ZÃ²n (Distans an Km &amp; Pri ant ZÃ²n)
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
              Fikse distans (km) ak pri fiks (HTG) ant 2 zÃ²n (egzanp: Kafou Lacho â†” Fort St-Michel = 1 km, 200 HTG; Madeline â†” Sant Vil = 3 km, 350 HTG). Sa aplike otomatikman nan tout sit la ak app mobil lan.
            </p>

            {(() => {
              const allZoneNames = Array.from(
                new Set([
                  ...Object.keys(pricing.zone_base_fees || {}),
                  ...Object.keys(zoneStreets || {}),
                ])
              );
              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14, alignItems: 'end' }}>
                  <datalist id="dlh-zones-list">
                    {allZoneNames.map(z => <option key={z} value={z} />)}
                  </datalist>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>ZÃ²n 1 (oswa ekri nouvo)</label>
                    <input
                      type="text"
                      list="dlh-zones-list"
                      placeholder="Ex: Kafou Lacho"
                      value={zonePairFrom}
                      onChange={e => setZonePairFrom(e.target.value)}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>ZÃ²n 2 (oswa ekri nouvo)</label>
                    <input
                      type="text"
                      list="dlh-zones-list"
                      placeholder="Ex: Fort St-Michel"
                      value={zonePairTo}
                      onChange={e => setZonePairTo(e.target.value)}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Distans (km)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Egz: 1"
                      value={zonePairKm}
                      onChange={e => setZonePairKm(e.target.value)}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Pri Fiks (HTG)</label>
                    <input
                      type="number"
                      placeholder="Egz: 200"
                      value={zonePairPrice}
                      onChange={e => setZonePairPrice(e.target.value)}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addZonePairOverride}
                    style={{ background: '#0F172A', color: '#FFF', border: 'none', borderRadius: 8, padding: '10px 16px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    + Ajoute Konparezon ZÃ²n
                  </button>
                </div>
              );
            })()}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from(
                new Set([
                  ...Object.keys(pricing.zone_route_distances || {}),
                  ...Object.keys(pricing.zone_route_prices || {}),
                ])
              ).map(key => {
                const km = pricing.zone_route_distances?.[key];
                const fixedPrice = pricing.zone_route_prices?.[key];
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div>
                      <strong>{key.replace('|', ' â†” ')}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {km !== undefined ? `Distans: ${km} km` : 'Distans pa defo'}
                        {fixedPrice !== undefined ? ` Â· Pri Fiks: ${fixedPrice} HTG` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        setPricing(prev => {
                          const dCopy = { ...(prev.zone_route_distances || {}) };
                          const pCopy = { ...(prev.zone_route_prices || {}) };
                          delete dCopy[key];
                          delete pCopy[key];
                          return { ...prev, zone_route_distances: dCopy, zone_route_prices: pCopy };
                        })
                      }
                      style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontWeight: 800 }}
                    >
                      Efase
                    </button>
                  </div>
                );
              })}
              {Object.keys(pricing.zone_route_distances || {}).length === 0 &&
                Object.keys(pricing.zone_route_prices || {}).length === 0 && (
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                    Poko gen konparezon 2 zÃ²n konfigire. Ajoute youn anlÃ¨ a (egzanp: Kafou Lacho â†” Fort St-Michel).
                  </div>
                )}
            </div>
          </div>

          {/* Street-to-Street Card */}
          <div className="card" style={{ padding: 20, borderRadius: 14 }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 6px' }}>
            Kalkile Distans (Km) &amp; Fikse Pri Ant 2 Ri
          </h2>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
            Chwazi pwen depa ak pwen rive (egz: Rue 20 A â†’ Rue 22 L) pou wÃ¨ distans estime a, korije km la, oswa fikse yon pri dirÃ¨k.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>ZÃ²n Depa</label>
              <select
                value={routeFromZone}
                onChange={e => { setRouteFromZone(e.target.value); setRouteFromStreet(''); }}
                style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              >
                {Object.keys(zoneStreets).map(z => <option key={z} value={z}>{z}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Ri Depa</label>
              <select
                value={routeFromStreet}
                onChange={e => setRouteFromStreet(e.target.value)}
                style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              >
                <option value="">-- Chwazi ri --</option>
                {fromStreets.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>ZÃ²n Rive</label>
              <select
                value={routeToZone}
                onChange={e => { setRouteToZone(e.target.value); setRouteToStreet(''); }}
                style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              >
                {Object.keys(zoneStreets).map(z => <option key={z} value={z}>{z}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Ri Rive</label>
              <select
                value={routeToStreet}
                onChange={e => setRouteToStreet(e.target.value)}
                style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              >
                <option value="">-- Chwazi ri --</option>
                {toStreets.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </div>
          </div>

          {estimatedKm !== null && (
            <div style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(79, 70, 229,0.1)', marginBottom: 14, fontWeight: 700, fontSize: '0.88rem' }}>
              ðŸ“ Distans GPS estime: <strong>{estimatedKm.toFixed(2)} km</strong> Â· Pri estime ak tarif/km ({pricing.per_km_rate_htg} HTG/km):{' '}
              <strong>{Math.max(pricing.min_delivery_fee_htg ?? 100, Math.round(estimatedKm * pricing.per_km_rate_htg))} HTG</strong>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 20 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Korije Distans (km)</label>
              <input
                type="number"
                step="0.1"
                placeholder="Egz: 0.8"
                value={routeCustomKm}
                onChange={e => setRouteCustomKm(e.target.value)}
                style={{ width: 140, padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: 4 }}>Pri Fiks Espesyal (HTG, opsyonÃ¨l)</label>
              <input
                type="number"
                placeholder="Egz: 200"
                value={routeCustomPrice}
                onChange={e => setRouteCustomPrice(e.target.value)}
                style={{ width: 170, padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)' }}
              />
            </div>
            <button
              onClick={addRouteOverride}
              style={{ background: '#4F46E5', color: '#FFF', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 800, cursor: 'pointer' }}
            >
              + Fikse Wout Sa a
            </button>
          </div>

          <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 10px' }}>Wout Konfigire yo</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Array.from(
              new Set([
                ...Object.keys(pricing.distance_overrides || {}),
                ...Object.keys(pricing.custom_route_prices || {}),
              ])
            ).map(key => {
              const km = pricing.distance_overrides?.[key];
              const fixedPrice = pricing.custom_route_prices?.[key];
              return (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <strong>{key.replace('|', ' â†’ ')}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {km !== undefined ? `Distans: ${km} km` : 'Distans oto'}
                      {fixedPrice !== undefined ? ` Â· Pri Fiks: ${fixedPrice} HTG` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setPricing(prev => {
                        const dCopy = { ...prev.distance_overrides };
                        const pCopy = { ...(prev.custom_route_prices || {}) };
                        delete dCopy[key];
                        delete pCopy[key];
                        return { ...prev, distance_overrides: dCopy, custom_route_prices: pCopy };
                      })
                    }
                    style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontWeight: 800 }}
                  >
                    Efase
                  </button>
                </div>
              );
            })}
            {Object.keys(pricing.distance_overrides || {}).length === 0 &&
              Object.keys(pricing.custom_route_prices || {}).length === 0 && (
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                  Poko gen okenn wout espesyal konfigire. Tout kalkil fÃ¨t otomatikman selon zÃ²n ak GPS ri yo.
                </div>
              )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
