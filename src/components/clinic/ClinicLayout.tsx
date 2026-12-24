import { useEffect, useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import type { PublicSettings } from '../../types';
import {
  CLINIC_BRAND,
  DENTAL_SERVICE_CATALOG,
  getClinicDisplayName,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicButton } from './ClinicPrimitives';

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
  const clinicName = getClinicDisplayName(publicSettings.businessName);

  useEffect(() => {
    setMobileOpen(false);
  }, [currentRoute]);

  const handleLink = (route: PublicRoute, hash?: string) => {
    setMobileOpen(false);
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
