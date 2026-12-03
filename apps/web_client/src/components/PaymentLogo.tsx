import React from 'react'

export function PaymentLogo({ method, size = 34 }: { method: string; size?: number }) {
  const m = method.toUpperCase()

  if (m.includes('MONCASH')) {
    // Digicel MonCash — signature red badge with clean MC + wallet mark
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="MonCash"
        style={{ flexShrink: 0 }}
      >
        <rect width="40" height="40" rx="9" fill="#E30613" />
        <path
          d="M9.5 13.5H27.5C29.1569 13.5 30.5 14.8431 30.5 16.5V26.5C30.5 28.1569 29.1569 29.5 27.5 29.5H12.5C10.8431 29.5 9.5 28.1569 9.5 26.5V13.5Z"
          fill="#FFFFFF"
          fillOpacity="0.16"
          stroke="#FFFFFF"
          strokeWidth="1.6"
        />
        <path
          d="M11 13.5V12C11 10.8954 11.8954 10 13 10H26.5C27.6046 10 28.5 10.8954 28.5 12V13.5"
          stroke="#FFD100"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <text
          x="20"
          y="24.2"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="10.5"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="-0.3"
        >
          MC
        </text>
      </svg>
    )
  }

  if (m.includes('NATCASH')) {
    // Natcom Natcash — signature Natcom blue badge with orange accent & NC mark
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="Natcash"
        style={{ flexShrink: 0 }}
      >
        <rect width="40" height="40" rx="9" fill="#0056B3" />
        <path d="M0 31C10 26 26 26 40 31V31C40 35.9706 35.9706 40 31 40H9C4.02944 40 0 35.9706 0 31Z" fill="#FF7A00" />
        <circle cx="20" cy="18.5" r="9.5" fill="#FFFFFF" fillOpacity="0.15" stroke="#FFFFFF" strokeWidth="1.5" />
        <text
          x="20"
          y="22.2"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="10.2"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="-0.2"
        >
          NC
        </text>
      </svg>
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
