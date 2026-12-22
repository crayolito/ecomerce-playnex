type IconProps = {
  className?: string;
};

const stroke = {
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function base(className?: string) {
  return {
    className,
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    "aria-hidden": true as const,
    ...stroke,
  };
}

export function AdminDashboardIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

export function AdminProductsIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 7.5L12 3l8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="M12 12v9" />
      <path d="M4 7.5l8 4.5 8-4.5" />
    </svg>
  );
}

export function AdminCategoriesIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 5h7l2 2h7v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
      <path d="M4 11h16" />
    </svg>
  );
}

export function AdminOrdersIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M8 6h13" />
      <path d="M8 12h13" />
      <path d="M8 18h13" />
      <path d="M3 6h.01" />
      <path d="M3 12h.01" />
      <path d="M3 18h.01" />
    </svg>
  );
}

export function AdminCustomersIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 19c0-3 2.5-5 6-5s6 2 6 5" />
      <path d="M17 11a2.5 2.5 0 1 0 0-5" />
      <path d="M21 19c0-2.2-1.5-3.8-3.5-4.4" />
    </svg>
  );
}

export function AdminInventoryIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 14h3" />
      <path d="M8 17h5" />
    </svg>
  );
}

export function AdminTicketsIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 0 1 4.6 1.2c0 1.5-2.1 2-2.1 3.3" />
      <path d="M12 17h.01" />
    </svg>
  );
}

export function AdminEmailIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

export function AdminSettingsIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

export function AdminLogoutIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function AdminMenuIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );
}

export function AdminCloseIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M6 6l12 12" />
      <path d="M18 6l-12 12" />
    </svg>
  );
}

export function AdminSalesIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 19V5" />
      <path d="M4 19h16" />
      <path d="M8 15l3-4 3 2 4-6" />
    </svg>
  );
}

export function AdminPendingIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function AdminStockIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 8h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z" />
      <path d="M8 8V6a4 4 0 0 1 8 0v2" />
    </svg>
  );
}

export function AdminColumnsIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="4" width="5" height="16" rx="1" />
      <rect x="10" y="4" width="5" height="16" rx="1" />
      <rect x="17" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

export function AdminSearchIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="11" cy="11" r="6" />
      <path d="M16 16l4 4" />
    </svg>
  );
}

export function AdminChevronDownIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function AdminChevronUpIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function AdminDesktopIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8" />
      <path d="M12 16v4" />
    </svg>
  );
}

export function AdminMobileIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

export function AdminUploadIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  );
}

export function AdminSortIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M8 6v12" />
      <path d="M5 15l3 3 3-3" />
      <path d="M16 18V6" />
      <path d="M13 9l3-3 3 3" />
    </svg>
  );
}

export function AdminEmptyIcon({ className }: IconProps) {
  return (
    <svg {...base(className)} width={32} height={32}>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 9h8" />
      <path d="M8 13h5" />
    </svg>
  );
}

export function AdminDeliveriesIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M3 7h13v10H3z" />
      <path d="M16 10h3l2 3v4h-5v-7z" />
      <circle cx="7" cy="18.5" r="1.5" />
      <circle cx="17.5" cy="18.5" r="1.5" />
    </svg>
  );
}

export function AdminSuppliersIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 20V9l8-5 8 5v11" />
      <path d="M9 20v-6h6v6" />
      <path d="M9 11h6" />
    </svg>
  );
}

export function AdminPagesIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6" />
      <path d="M9 16h6" />
    </svg>
  );
}

export function AdminHomeIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M3 11.5L12 4l9 7.5" />
      <path d="M5.5 10.5V20h13v-9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function AdminStoreIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 10l1.5-5.5h13L20 10" />
      <path d="M4 10a3 3 0 006 0 3 3 0 006 0 3 3 0 004 0" />
      <path d="M5.5 12.5V20h13v-7.5" />
      <path d="M9.5 20v-4.5h5V20" />
    </svg>
  );
}

export function AdminThemeIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="9" cy="9.5" r="1.4" />
      <circle cx="14.5" cy="8.5" r="1.4" />
      <circle cx="16" cy="13.5" r="1.4" />
      <circle cx="10.5" cy="15.5" r="1.4" />
    </svg>
  );
}

export function AdminPaymentsIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 10h18" />
      <path d="M7 15h4" />
    </svg>
  );
}

export function AdminMoreIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </svg>
  );
}

export function AdminShieldIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M12 3l7 3v5c0 4.5-3 7.5-7 10-4-2.5-7-5.5-7-10V6l7-3z" />
      <path d="M9.5 11.5l2 2 3.5-3.5" />
    </svg>
  );
}
