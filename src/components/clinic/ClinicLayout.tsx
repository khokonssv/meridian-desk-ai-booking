import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Menu, X } from 'lucide-react';
import type { PublicSettings } from '../../types';
import {
  CLINIC_BRAND,
  DENTAL_SERVICE_CATALOG,
  getClinicDisplayName,
  type DentalServiceTemplate,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicButton } from './ClinicPrimitives';

const SERVICE_CATEGORIES: Array<DentalServiceTemplate['category']> = [
  'Preventive & General',
  'Cosmetic',
  'Restorative',
  'Specialty & Urgent',
];

interface ClinicLayoutProps {
  currentRoute: PublicRoute;
  publicSettings: PublicSettings;
  onNavigate: (route: PublicRoute, hash?: string) => void;
  children: ReactNode;
}

const DESKTOP_NAV: Array<{ label: string; route: PublicRoute }> = [
  { label: 'About', route: '/about' },
  { label: 'Services', route: '/services' },
  { label: 'Dentists', route: '/dentists' },
  { label: 'New Patients', route: '/new-patients' },
  { label: 'Resources', route: '/patient-resources' },
  { label: 'Contact', route: '/contact' },
];

const MOBILE_NAV: Array<{ label: string; route: PublicRoute }> = [
  { label: 'Home', route: '/' },
  { label: 'About Us', route: '/about' },
  { label: 'Dental Services', route: '/services' },
  { label: 'Our Dentists', route: '/dentists' },
  { label: 'New Patients', route: '/new-patients' },
  { label: 'Patient Resources', route: '/patient-resources' },
  { label: 'Dental Emergency', route: '/dental-emergency' },
  { label: 'Contact', route: '/contact' },
];

export function ClinicLayout({
  currentRoute,
  publicSettings,
  onNavigate,
  children,
}: ClinicLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileServicesOpen, setMobileServicesOpen] = useState(false);
  const [activeMobileCategory, setActiveMobileCategory] = useState<string | null>(null);
  const [servicesMenuOpen, setServicesMenuOpen] = useState(false);
  const [activeDesktopCategory, setActiveDesktopCategory] = useState<string | null>(null);
  const servicesMenuRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const clinicName = getClinicDisplayName(publicSettings.businessName);

  const menuCategories = useMemo(() => {
    const knownNames = new Set(
      DENTAL_SERVICE_CATALOG.map((s) => s.title.trim().toLowerCase()),
    );
    const extras = (publicSettings.services || [])
      .map((s) => s.name?.trim())
      .filter((name): name is string => Boolean(name) && !knownNames.has(name.toLowerCase()))
      .map((title) => ({
        key: `custom-${title.toLowerCase().replace(/\s+/g, '-')}`,
        title,
        route: '/book-appointment' as PublicRoute,
        categoryLabel: 'Additional Services',
      }));

    const catalogItems = DENTAL_SERVICE_CATALOG.map((s) => ({
      key: s.slug,
      title: s.title,
      route: (s.hasDetailPage ? `/services/${s.slug}` : '/book-appointment') as PublicRoute,
      categoryLabel: s.category as string,
      rawCategory: s.category,
    }));

    return [
      {
        id: 'All',
        label: 'All',
        route: '/services' as PublicRoute,
        items: [
          ...catalogItems.map(({ key, title, route, categoryLabel }) => ({
            key,
            title,
            route,
            categoryLabel,
          })),
          ...extras,
        ],
      },
      ...SERVICE_CATEGORIES.map((category) => ({
        id: category,
        label: category,
        route: '/services' as PublicRoute,
        items: catalogItems
          .filter((item) => item.rawCategory === category)
          .map(({ key, title, route, categoryLabel }) => ({
            key,
            title,
            route,
            categoryLabel,
          })),
      })),
      ...(extras.length > 0
        ? [
            {
              id: 'Additional Services',
              label: 'Additional Services',
              route: '/book-appointment' as PublicRoute,
              items: extras,
            },
          ]
        : []),
    ];
  }, [publicSettings.services]);

  const activeCategoryObj = useMemo(
    () => menuCategories.find((c) => c.id === activeDesktopCategory) || null,
    [menuCategories, activeDesktopCategory],
  );

  useEffect(() => {
    setMobileOpen(false);
    setMobileServicesOpen(false);
    setActiveMobileCategory(null);
    setServicesMenuOpen(false);
    setActiveDesktopCategory(null);
  }, [currentRoute]);

  useEffect(() => {
    if (!servicesMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (servicesMenuRef.current && !servicesMenuRef.current.contains(e.target as Node)) {
        setServicesMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setServicesMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [servicesMenuOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const openServicesHover = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setServicesMenuOpen(true);
  };

  const scheduleServicesClose = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setServicesMenuOpen(false);
      setActiveDesktopCategory(null);
    }, 160);
  };

  const handleLink = (route: PublicRoute, hash?: string) => {
    setMobileOpen(false);
    setMobileServicesOpen(false);
    setActiveMobileCategory(null);
    setServicesMenuOpen(false);
    setActiveDesktopCategory(null);
    onNavigate(route, hash);
  };

  const isNavActive = (itemRoute: PublicRoute) => {
    if (currentRoute === itemRoute) return true;
    if (itemRoute !== '/' && currentRoute.startsWith(`${itemRoute}/`)) return true;
    return false;
  };

  return (
    <div className="clinic-scope min-h-screen flex flex-col bg-[#FAF9F5] text-[#103B3E]">
      {/* Sticky Single-Row Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F5]/95 backdrop-blur-sm border-b border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-6">
          {/* Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleLink('/');
            }}
            className="font-editorial text-xl sm:text-[22px] tracking-tight text-[#103B3E] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#164E52] rounded-sm"
          >
            {clinicName}
          </a>

          {/* Primary Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#596B70]"
          >
            {DESKTOP_NAV.map((item) => {
              const active = isNavActive(item.route);
              if (item.route === '/services') {
                return (
                  <div
                    key={item.route}
                    ref={servicesMenuRef}
                    className="relative"
                    onMouseEnter={openServicesHover}
                    onMouseLeave={scheduleServicesClose}
                  >
                    <button
                      type="button"
                      aria-expanded={servicesMenuOpen}
                      aria-haspopup="true"
                      onClick={() => setServicesMenuOpen((v) => !v)}
                      className={`relative py-1 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors hover:text-[#103B3E] cursor-pointer ${
                        active || servicesMenuOpen
                          ? 'text-[#164E52] after:content-[""] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-px after:bg-[#164E52]'
                          : ''
                      }`}
                    >
                      <span>{item.label}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          servicesMenuOpen ? 'rotate-180 text-[#164E52]' : 'text-[#596B70]'
                        }`}
                      />
                    </button>

                    {servicesMenuOpen ? (
                      <div
                        role="menu"
                        aria-label="Dental service categories"
                        className="absolute left-0 top-full pt-3 z-50 flex items-start gap-1.5"
                      >
                        {/* Primary 5 Categories Menu */}
                        <div className="w-[248px] bg-white border border-[#E4E9E5] rounded-2xl shadow-[0_20px_50px_-18px_rgba(16,59,62,0.22)] p-1.5 space-y-0.5 shrink-0">
                          {menuCategories.map((cat) => {
                            const isActive = activeDesktopCategory === cat.id;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                role="menuitem"
                                aria-expanded={isActive}
                                aria-haspopup="menu"
                                onMouseEnter={() => setActiveDesktopCategory(cat.id)}
                                onFocus={() => setActiveDesktopCategory(cat.id)}
                                onClick={() => {
                                  if (cat.id === 'All') {
                                    handleLink('/services');
                                  } else {
                                    setActiveDesktopCategory((prev) =>
                                      prev === cat.id ? null : cat.id,
                                    );
                                  }
                                }}
                                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left text-[13px] transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-[#DCEAE3]/55 text-[#103B3E] font-semibold'
                                    : 'text-[#103B3E] font-medium hover:bg-[#FAF9F5]'
                                }`}
                              >
                                <span className="truncate">{cat.label}</span>
                                <span className="inline-flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`text-[11px] tabular-nums ${
                                      isActive ? 'text-[#164E52]' : 'text-[#596B70]'
                                    }`}
                                  >
                                    {cat.items.length}
                                  </span>
                                  <ChevronRight
                                    className={`w-3.5 h-3.5 transition-transform ${
                                      isActive
                                        ? 'text-[#164E52] translate-x-0.5'
                                        : 'text-[#8A999D]'
                                    }`}
                                  />
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Nested Services Flyout Panel for Active Category */}
                        {activeCategoryObj ? (
                          <div
                            role="menu"
                            aria-label={`${activeCategoryObj.label} services`}
                            className={`bg-white border border-[#E4E9E5] rounded-2xl shadow-[0_20px_50px_-18px_rgba(16,59,62,0.22)] overflow-hidden shrink-0 ${
                              activeCategoryObj.id === 'All' ? 'w-[500px]' : 'w-[272px]'
                            }`}
                          >
                            <div className="px-4 py-2.5 bg-[#FAF9F5] border-b border-[#E4E9E5] flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#164E52]">
                                {activeCategoryObj.id === 'All'
                                  ? 'All Dental Services'
                                  : activeCategoryObj.label}
                              </span>
                              <span className="text-[11px] text-[#596B70] tabular-nums">
                                {activeCategoryObj.items.length}{' '}
                                {activeCategoryObj.items.length === 1 ? 'service' : 'services'}
                              </span>
                            </div>

                            <div
                              className={`p-1.5 max-h-[420px] overflow-y-auto ${
                                activeCategoryObj.id === 'All'
                                  ? 'grid grid-cols-2 gap-0.5'
                                  : 'space-y-0.5'
                              }`}
                            >
                              {activeCategoryObj.items.map((srv) => (
                                <a
                                  key={srv.key}
                                  href={srv.route}
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    handleLink(srv.route);
                                  }}
                                  className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-medium text-[#103B3E] hover:bg-[#FAF9F5] hover:text-[#164E52] transition-colors"
                                >
                                  <span className="min-w-0">
                                    <span className="block leading-snug truncate">
                                      {srv.title}
                                    </span>
                                    {activeCategoryObj.id === 'All' ? (
                                      <span className="block text-[10px] font-normal text-[#596B70] truncate mt-0.5">
                                        {srv.categoryLabel}
                                      </span>
                                    ) : null}
                                  </span>
                                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#164E52] opacity-0 -translate-x-0.5 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
                                </a>
                              ))}
                            </div>

                            <div className="px-4 py-2.5 bg-[#FAF9F5] border-t border-[#E4E9E5] flex items-center justify-between gap-3 text-[11px]">
                              <a
                                href="/services"
                                role="menuitem"
                                onClick={(e) => {
                                  e.preventDefault();
                                  handleLink('/services');
                                }}
                                className="font-medium text-[#596B70] hover:text-[#103B3E] transition-colors"
                              >
                                View services page
                              </a>
                              <a
                                href="/book-appointment"
                                role="menuitem"
                                onClick={(e) => {
                                  e.preventDefault();
                                  handleLink('/book-appointment');
                                }}
                                className="inline-flex items-center gap-1 font-semibold text-[#164E52] hover:text-[#103B3E] transition-colors"
                              >
                                <span>Book</span>
                                <ArrowRight className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              }

              return (
                <a
                  key={item.route}
                  href={item.route}
                  onClick={(e) => {
                    e.preventDefault();
                    handleLink(item.route);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors hover:text-[#103B3E] ${
                    active
                      ? 'text-[#164E52] after:content-[""] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-px after:bg-[#164E52]'
                      : ''
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Primary Action + Mobile Menu Trigger */}
          <div className="flex items-center gap-3 shrink-0">
            <ClinicButton
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => handleLink('/book-appointment')}
            >
              Book Appointment
            </ClinicButton>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E4E9E5] bg-white text-[#103B3E] cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen ? (
          <div className="lg:hidden border-t border-[#E4E9E5] bg-[#FAF9F5] px-5 py-5 space-y-4 max-h-[82vh] overflow-y-auto">
            <nav
              aria-label="Mobile navigation"
              className="flex flex-col divide-y divide-[#E4E9E5]"
            >
              {MOBILE_NAV.map((item) => {
                const active = isNavActive(item.route);
                if (item.route === '/services') {
                  return (
                    <div key={item.route} className="py-1">
                      <button
                        type="button"
                        aria-expanded={mobileServicesOpen}
                        onClick={() => setMobileServicesOpen((v) => !v)}
                        className={`w-full py-2.5 flex items-center justify-between text-base font-medium transition-colors cursor-pointer ${
                          active || mobileServicesOpen ? 'text-[#164E52]' : 'text-[#103B3E]'
                        }`}
                      >
                        <span>{item.label}</span>
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-150 ${
                            mobileServicesOpen ? 'rotate-180 text-[#164E52]' : 'text-[#596B70]'
                          }`}
                        />
                      </button>
                      {mobileServicesOpen ? (
                        <div className="pb-2 pt-1 pl-2 space-y-1">
                          {menuCategories.map((cat) => {
                            const catOpen = activeMobileCategory === cat.id;
                            return (
                              <div key={cat.id} className="rounded-xl overflow-hidden">
                                <button
                                  type="button"
                                  aria-expanded={catOpen}
                                  onClick={() =>
                                    setActiveMobileCategory((prev) =>
                                      prev === cat.id ? null : cat.id,
                                    )
                                  }
                                  className={`w-full px-3 py-2 flex items-center justify-between text-sm font-medium rounded-xl transition-colors cursor-pointer ${
                                    catOpen
                                      ? 'bg-[#DCEAE3]/50 text-[#103B3E]'
                                      : 'text-[#3D4F54] hover:bg-white'
                                  }`}
                                >
                                  <span>{cat.label}</span>
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="text-xs text-[#596B70] tabular-nums">
                                      {cat.items.length}
                                    </span>
                                    <ChevronDown
                                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                                        catOpen ? 'rotate-180 text-[#164E52]' : 'text-[#8A999D]'
                                      }`}
                                    />
                                  </span>
                                </button>
                                {catOpen ? (
                                  <ul className="py-1.5 pl-4 pr-2 space-y-0.5 border-l border-[#DDE4DF] ml-3 my-1">
                                    {cat.items.map((srv) => (
                                      <li key={srv.key}>
                                        <a
                                          href={srv.route}
                                          onClick={(e) => {
                                            e.preventDefault();
                                            handleLink(srv.route);
                                          }}
                                          className="block py-1.5 text-sm text-[#3D4F54] hover:text-[#164E52] transition-colors"
                                        >
                                          {srv.title}
                                        </a>
                                      </li>
                                    ))}
                                  </ul>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                }

                return (
                  <a
                    key={item.route}
                    href={item.route}
                    onClick={(e) => {
                      e.preventDefault();
                      handleLink(item.route);
                    }}
                    className={`py-3 text-base font-medium transition-colors ${
                      active ? 'text-[#164E52]' : 'text-[#103B3E]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
              <a
                href="/doctor"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/doctor');
                }}
                className="py-3 text-base font-medium text-[#164E52]"
              >
                Doctor Portal
              </a>
              <a
                href="/admin"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/admin');
                }}
                className="py-3 text-base font-medium text-[#596B70]"
              >
                Staff Portal
              </a>
            </nav>
            <ClinicButton
              fullWidth
              size="lg"
              onClick={() => handleLink('/book-appointment')}
            >
              Book an Appointment
            </ClinicButton>
          </div>
        ) : null}
      </header>

      <main className="flex-1">{children}</main>

      {/* Deep Teal Editorial Footer */}
      <footer className="bg-[#103B3E] text-white/85 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-14 sm:py-16">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10">
            {/* Brand column */}
            <div className="lg:col-span-4 space-y-4">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/');
                }}
                className="font-editorial text-2xl text-white inline-block"
              >
                {clinicName}
              </a>
              <p className="text-sm text-white/75 leading-relaxed max-w-sm">
                {CLINIC_BRAND.footerSummary}
              </p>
              <a
                href="/dental-emergency"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/dental-emergency');
                }}
                className="inline-block text-xs font-medium text-[#C4A46B] hover:underline underline-offset-4"
              >
                Urgent Dental Emergency Information
              </a>
              {CLINIC_BRAND.contactMeta.socialLinks.length > 0 ? (
                <div className="flex flex-wrap gap-4 pt-2 text-xs text-white/75">
                  {CLINIC_BRAND.contactMeta.socialLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-white underline-offset-4 hover:underline"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Navigation */}
            <div className="lg:col-span-2 space-y-3">
              <h3 className="font-sans text-xs font-semibold tracking-[0.06em] text-[#C4A46B]">
                Practice
              </h3>
              <ul className="space-y-2.5 text-sm">
                {MOBILE_NAV.slice(0, 6).map((item) => (
                  <li key={item.route}>
                    <a
                      href={item.route}
                      onClick={(e) => {
                        e.preventDefault();
                        handleLink(item.route);
                      }}
                      className="text-white/75 hover:text-white transition-colors"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
                <li>
                  <a
                    href="/contact"
                    onClick={(e) => {
                      e.preventDefault();
                      handleLink('/contact');
                    }}
                    className="text-white/75 hover:text-white transition-colors"
                  >
                    Contact
                  </a>
                </li>
              </ul>
            </div>

            {/* Dental Services */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="font-sans text-xs font-semibold tracking-[0.06em] text-[#C4A46B]">
                Dental Services
              </h3>
              <ul className="space-y-2 text-sm">
                {DENTAL_SERVICE_CATALOG.filter((s) => s.hasDetailPage)
                  .slice(0, 8)
                  .map((srv) => (
                    <li key={srv.slug}>
                      <a
                        href={`/services/${srv.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          handleLink(`/services/${srv.slug}`);
                        }}
                        className="text-white/75 hover:text-white transition-colors"
                      >
                        {srv.title}
                      </a>
                    </li>
                  ))}
              </ul>
            </div>

            {/* Location & Hours */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="font-sans text-xs font-semibold tracking-[0.06em] text-[#C4A46B]">
                Visit &amp; Hours
              </h3>
              <div className="space-y-1.5 text-sm text-white/75">
                {publicSettings.locations.map((loc) => (
                  <p key={loc}>{loc}</p>
                ))}
                {CLINIC_BRAND.contactMeta.address ? (
                  <p>{CLINIC_BRAND.contactMeta.address}</p>
                ) : null}
                {CLINIC_BRAND.contactMeta.phone ? (
                  <p>{CLINIC_BRAND.contactMeta.phone}</p>
                ) : null}
                {CLINIC_BRAND.contactMeta.email ? (
                  <p>{CLINIC_BRAND.contactMeta.email}</p>
                ) : null}
              </div>
              <div className="pt-2 border-t border-white/10 space-y-1 text-xs text-white/70">
                {publicSettings.businessHours
                  .filter((h) => !h.closed)
                  .slice(0, 5)
                  .map((h) => (
                    <div key={h.day} className="flex justify-between gap-4">
                      <span>{h.day.slice(0, 3)}</span>
                      <span className="tabular-nums">
                        {h.open} – {h.close}
                      </span>
                    </div>
                  ))}
                <p className="pt-1 text-white/55">
                  Timezone: {publicSettings.defaultTimezone}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-white/60">
            <p>
              © {new Date().getFullYear()} {clinicName}. All rights reserved.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/privacy');
                }}
                className="hover:text-white transition-colors"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/terms');
                }}
                className="hover:text-white transition-colors"
              >
                Terms &amp; Conditions
              </a>
              <a
                href="/book-appointment"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/book-appointment');
                }}
                className="hover:text-white transition-colors"
              >
                Book Appointment
              </a>
              <a
                href="/doctor"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/doctor');
                }}
                className="hover:text-white transition-colors"
              >
                Doctor Portal
              </a>
              <a
                href="/admin"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/admin');
                }}
                className="hover:text-white transition-colors"
              >
                Staff Portal
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
