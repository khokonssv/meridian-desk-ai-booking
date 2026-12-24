import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { PublicSettings } from '../../types';
import {
  CLINIC_IMAGES,
  DENTAL_FAQS,
  DENTAL_SERVICE_CATALOG,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  DentalServiceCard,
  EditorialCtaBanner,
  FaqAccordion,
  SectionHeader,
  ServiceCard,
} from '../../components/clinic/ClinicPrimitives';

interface ServicesPageProps {
  publicSettings: PublicSettings;
  onNavigate: (route: PublicRoute) => void;
}

const CATEGORIES = [
  'All',
  'Preventive & General',
  'Cosmetic',
  'Restorative',
  'Specialty & Urgent',
] as const;

export function ServicesPage({ publicSettings, onNavigate }: ServicesPageProps) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');

  const filtered =
    category === 'All'
      ? DENTAL_SERVICE_CATALOG
      : DENTAL_SERVICE_CATALOG.filter((s) => s.category === category);

  return (
    <div>
      {/* Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-16 sm:pt-16 sm:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <div className="flex items-center gap-3">
              <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
              <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
                Dental Services
              </p>
            </div>
            <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
              Comprehensive care options, clearly explained
            </h1>
            <p className="text-base text-[#596B70] leading-relaxed max-w-[54ch]">
              Browse your clinic’s active configured appointment types alongside editable dental service templates. Unsupported services remain labeled as placeholders until confirmed in Settings.
            </p>
            <div className="pt-1">
              <ClinicButton
                size="lg"
                onClick={() => onNavigate('/book-appointment')}
              >
                Book an Appointment
                <ArrowRight className="w-4 h-4" />
              </ClinicButton>
            </div>
          </div>

          <div className="lg:col-span-6">
            <ClinicImage
              src={CLINIC_IMAGES.dentalTreatmentSuite.src}
              alt={CLINIC_IMAGES.dentalTreatmentSuite.alt}
              loading="eager"
              containerClassName="rounded-2xl aspect-[16/10] lg:h-full w-full border border-[#E4E9E5]"
              fallbackLabel="Modern dental treatment room"
            />
          </div>
        </div>
      </section>

      {/* Active Configured Booking Services */}
      <section className="bg-white border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-20 space-y-10">
          <SectionHeader
            kicker="Configured Offerings"
            title="Active appointment types"
            description="Loaded directly from your clinic’s live public settings and available for online booking."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {publicSettings.services.map((srv, idx) => (
              <ServiceCard
                key={srv.id}
                service={srv}
                index={idx}
                onLearnMore={() => onNavigate('/book-appointment')}
                onBook={() => onNavigate('/book-appointment')}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Editable Dental Service Catalog with Category Navigation */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-10">
        <div className="space-y-6">
          <SectionHeader
            kicker="Service Directory Templates"
            title="Explore dental care categories"
            description="Click any service with a dedicated page to preview the reusable service detail template. Confirm active offerings before launch."
          />

          <div
            role="tablist"
            aria-label="Filter dental services by category"
            className="flex flex-wrap items-center gap-2 border-b border-[#E4E9E5] pb-4"
          >
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat)}
                  className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#164E52] text-white'
                      : 'bg-white border border-[#E4E9E5] text-[#596B70] hover:text-[#103B3E] hover:border-[#164E52]/35'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((srv) => (
            <DentalServiceCard
              key={srv.slug}
              service={srv}
              onLearnMore={
                srv.hasDetailPage
                  ? () => onNavigate(`/services/${srv.slug}`)
                  : undefined
              }
              onBook={() => onNavigate('/book-appointment')}
            />
          ))}
        </div>
      </section>

      {/* FAQs */}
      <section className="bg-white border-t border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-4">
            <SectionHeader
              kicker="Common Questions"
              title="Planning your dental visit"
              description="General answers regarding appointments, insurance, and preventive schedules."
            />
          </div>
          <div className="lg:col-span-8">
            <FaqAccordion faqs={DENTAL_FAQS} />
          </div>
        </div>
      </section>

      <EditorialCtaBanner onPrimary={() => onNavigate('/book-appointment')} />
    </div>
  );
}
