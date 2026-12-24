import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { PublicSettings } from '../../types';
import {
  CLINIC_BRAND,
  CLINIC_DENTISTS,
  CLINIC_IMAGES,
  CLINIC_TESTIMONIALS,
  DENTAL_FAQS,
  DENTAL_SERVICE_CATALOG,
  getClinicIntroCopy,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  DentalServiceCard,
  DentistCard,
  EditorialCtaBanner,
  FaqAccordion,
  SectionHeader,
  ServiceCard,
  TestimonialSlider,
} from '../../components/clinic/ClinicPrimitives';

interface HomePageProps {
  publicSettings: PublicSettings;
  onNavigate: (route: PublicRoute, hash?: string) => void;
}

export function HomePage({ publicSettings, onNavigate }: HomePageProps) {
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const introCopy = getClinicIntroCopy(publicSettings.description);
  const displayedCatalog = showAllCatalog
    ? DENTAL_SERVICE_CATALOG
    : DENTAL_SERVICE_CATALOG.slice(0, 6);

  return (
    <div>
      {/* Hero Split */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-10 pb-14 sm:pt-14 sm:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6 lg:pr-4">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
                <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
                  {CLINIC_BRAND.heroKicker}
                </p>
              </div>
              <h1 className="font-editorial text-[2.55rem] sm:text-5xl lg:text-[3.75rem] text-[#103B3E] leading-[1.06] tracking-[-0.015em] [text-wrap:balance]">
                {CLINIC_BRAND.heroHeadline}
              </h1>
              <p className="text-base sm:text-[17px] text-[#596B70] leading-relaxed max-w-[50ch]">
                {introCopy}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <ClinicButton
                size="lg"
                onClick={() => onNavigate('/book-appointment')}
              >
                Book an Appointment
                <ArrowRight className="w-4 h-4" />
              </ClinicButton>
              <ClinicButton
                variant="secondary"
                size="lg"
                onClick={() => onNavigate('/services')}
              >
                Explore Our Services
              </ClinicButton>
            </div>

            <div className="pt-4 border-t border-[#E4E9E5] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#596B70]">
              <span>{publicSettings.locations.join(' / ')}</span>
              <span aria-hidden="true">·</span>
              <span>Gentle modern dentistry</span>
              <span aria-hidden="true">·</span>
              <span>Online availability check</span>
            </div>
          </div>

          <div className="lg:col-span-6 relative">
            <div className="relative h-full">
              <div
                className="hidden sm:block absolute -bottom-3 -right-3 w-2/3 h-2/3 rounded-2xl border border-[#C4A46B]/45 pointer-events-none"
                aria-hidden="true"
              />
              <ClinicImage
                src={CLINIC_IMAGES.dentalHeroSmile.src}
                alt={CLINIC_IMAGES.dentalHeroSmile.alt}
                loading="eager"
                containerClassName="relative rounded-2xl aspect-[4/3] lg:aspect-auto lg:h-full lg:min-h-[470px] w-full border border-[#E4E9E5]"
                fallbackLabel="Smiling patient in modern dental clinic"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Four Visual Trust Highlights */}
      <section className="bg-[#DCEAE3]/45 border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-12 sm:py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-6">
            {CLINIC_BRAND.trustHighlights.map((item, idx) => (
              <div
                key={item.title}
                className={`space-y-2 ${
                  idx > 0 ? 'lg:border-l lg:border-[#164E52]/12 lg:pl-6' : ''
                }`}
              >
                <p className="text-sm font-semibold text-[#103B3E]">{item.title}</p>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Active Configured Booking Services */}
      {publicSettings.services.length > 0 ? (
        <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-16 sm:pt-24 space-y-10">
          <SectionHeader
            kicker="Active Appointment Types"
            title="Currently bookable consultations"
            description="These appointment types are loaded directly from your clinic’s live Settings configuration and can be booked online today."
            action={
              <ClinicButton
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('/book-appointment')}
              >
                Check availability
              </ClinicButton>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {publicSettings.services.map((srv, idx) => (
              <ServiceCard
                key={srv.id}
                service={srv}
                index={idx}
                onLearnMore={() => onNavigate('/services')}
                onBook={() => onNavigate('/book-appointment')}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Dental Services Catalog Templates */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-12">
        <SectionHeader
          kicker="Dental Care Categories"
          title="Comprehensive care templates ready for your clinic"
          description="Explore our editable dental service pages below. Each category is clearly labeled as a placeholder until confirmed as an active offering in Settings."
          action={
            <ClinicButton
              variant="secondary"
              size="sm"
              onClick={() => onNavigate('/services')}
            >
              View all services
            </ClinicButton>
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {displayedCatalog.map((service) => (
            <DentalServiceCard
              key={service.slug}
              service={service}
              onLearnMore={
                service.hasDetailPage
                  ? () => onNavigate(`/services/${service.slug}`)
                  : undefined
              }
              onBook={() => onNavigate('/book-appointment')}
            />
          ))}
        </div>

        <div className="flex justify-center pt-2">
          <ClinicButton
            variant="secondary"
            onClick={() => setShowAllCatalog((v) => !v)}
          >
            {showAllCatalog ? 'Show fewer categories' : `View all ${DENTAL_SERVICE_CATALOG.length} dental categories`}
          </ClinicButton>
        </div>
      </section>

      {/* Why Choose Our Clinic */}
      <section className="bg-white border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-stretch">
            <div className="lg:col-span-6 flex flex-col gap-6">
              <SectionHeader
                kicker="Why Choose Our Clinic"
                title="Calm, modern dentistry built around patient comfort"
                description="From welcoming daylight rooms to plain-language treatment planning, every detail supports a quieter dental experience."
              />
              <ClinicImage
                src={CLINIC_IMAGES.dentalTreatmentSuite.src}
                alt={CLINIC_IMAGES.dentalTreatmentSuite.alt}
                containerClassName="rounded-2xl aspect-[16/10] w-full flex-1 border border-[#E4E9E5]"
                fallbackLabel="Modern dental treatment suite"
              />
            </div>

            <div className="lg:col-span-6 flex flex-col justify-center">
              <ol className="divide-y divide-[#E4E9E5] border-y border-[#E4E9E5]">
                {CLINIC_BRAND.values.map((val) => (
                  <li
                    key={val.index}
                    className="py-4 sm:py-5 flex items-baseline gap-5"
                  >
                    <span className="font-mono-data text-xs text-[#C4A46B] shrink-0">
                      {val.index}
                    </span>
                    <div className="space-y-1">
                      <h3 className="font-editorial text-xl text-[#103B3E]">
                        {val.title}
                      </h3>
                      <p className="text-sm text-[#596B70] leading-relaxed">
                        {val.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="pt-7">
                <ClinicButton
                  variant="secondary"
                  onClick={() => onNavigate('/about')}
                >
                  About our practice
                  <ArrowRight className="w-4 h-4" />
                </ClinicButton>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Meet Our Dentists */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-12">
        <SectionHeader
          kicker="Our Dentists"
          title="Meet the team supporting your smile"
          description="Directory profiles below are editable placeholders ready to be updated with verified dentist names, qualifications, and registrations."
          action={
            <ClinicButton
              variant="secondary"
              size="sm"
              onClick={() => onNavigate('/dentists')}
            >
              View dental team
            </ClinicButton>
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
          {CLINIC_DENTISTS.map((doc) => (
            <DentistCard
              key={doc.id}
              dentist={doc}
              onViewProfile={() => onNavigate(`/dentists/${doc.id}`)}
              onBook={() => onNavigate('/book-appointment')}
            />
          ))}
        </div>
      </section>

      {/* 4-Step Patient Journey */}
      <section className="bg-[#DCEAE3]/40 border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-12">
          <SectionHeader
            kicker="Your First Visit"
            title="A clear, comfortable four-step patient journey"
            description="Every appointment follows a calm, predictable flow designed to keep you informed at every step."
            action={
              <ClinicButton
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('/new-patients')}
              >
                New patient guide
              </ClinicButton>
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {CLINIC_BRAND.patientJourney.map((item) => (
              <div
                key={item.step}
                className="bg-white border border-[#E4E9E5] rounded-2xl p-6 space-y-3"
              >
                <span className="font-mono-data text-xs text-[#C4A46B]">
                  Step {item.step}
                </span>
                <h3 className="font-editorial text-2xl text-[#103B3E] leading-snug">
                  {item.title}
                </h3>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Testimonials Slider */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-10">
        <SectionHeader
          kicker="Patient Reflections"
          title="Sample patient testimonial showcase"
          description="Use the slider controls to preview the testimonial layout. Replace placeholders with verified, consented reviews before launch."
        />
        <TestimonialSlider testimonials={CLINIC_TESTIMONIALS} />
      </section>

      {/* Dental FAQs */}
      <section className="bg-white border-t border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-4 space-y-5">
              <SectionHeader
                kicker="Frequently Asked Questions"
                title="Answers before you visit"
                description="General editable dental clinic information. Not a substitute for an individual dental examination."
              />
              <div className="pt-2">
                <ClinicButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('/patient-resources')}
                >
                  Explore patient resources
                </ClinicButton>
              </div>
            </div>
            <div className="lg:col-span-8">
              <FaqAccordion faqs={DENTAL_FAQS} />
            </div>
          </div>
        </div>
      </section>

      {/* Final Photo-Backed CTA */}
      <EditorialCtaBanner
        title="Schedule a comfortable dental consultation"
        description="Check live Google Calendar availability online or send our clinic a request. Our team replies with clear confirmation details."
        onPrimary={() => onNavigate('/book-appointment')}
        secondaryLabel="Contact Clinic"
        onSecondary={() => onNavigate('/contact')}
        image={CLINIC_IMAGES.dentalConsultationCare}
      />
    </div>
  );
}
