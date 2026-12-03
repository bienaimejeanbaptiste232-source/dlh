import React from 'react'

export function PaymentLogo({ method, size = 34 }: { method: string; size?: number }) {
  const m = method.toUpperCase()

  if (m.includes('MONCASH')) {
    return (
      <img
        src="/payments/moncash.png"
        alt="MonCash"
        width={size}
        height={size}
        style={{
          width: size,
          height: size,
          borderRadius: 8,
          objectFit: 'cover',
          flexShrink: 0,
          display: 'block',
        }}
      />
    )
  }

  if (m.includes('NATCASH')) {
    return (
      <img
        src="/payments/natcash.jpg"
        alt="Natcash"
        width={size}
        height={size}
        style={{
          width: size,
          height: size,
          borderRadius: 8,
          objectFit: 'cover',
          flexShrink: 0,
          display: 'block',
        }}
      />
    )
  }

  // Cash on delivery — clean emerald banknote icon
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Kach"
      style={{ flexShrink: 0 }}
    >
      <rect width="40" height="40" rx="9" fill="#ECFDF5" stroke="#A7F3D0" strokeWidth="1.2" />
      <rect x="8" y="12" width="24" height="16" rx="3" stroke="#059669" strokeWidth="1.8" fill="#FFFFFF" />
      <circle cx="20" cy="20" r="3.5" stroke="#059669" strokeWidth="1.8" />
      <path d="M11.5 16V16.01M28.5 24V24.01" stroke="#059669" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
