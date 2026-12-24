import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import {
  DENTAL_SERVICE_CATALOG,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  EditorialCtaBanner,
  FaqAccordion,
  SectionHeader,
} from '../../components/clinic/ClinicPrimitives';

interface ServiceDetailPageProps {
  slug: string;
  onNavigate: (route: PublicRoute) => void;
}

export function ServiceDetailPage({ slug, onNavigate }: ServiceDetailPageProps) {
  const service =
    DENTAL_SERVICE_CATALOG.find((s) => s.slug === slug && s.hasDetailPage) ||
    DENTAL_SERVICE_CATALOG[0];

  const related = DENTAL_SERVICE_CATALOG.filter(
    (s) => s.hasDetailPage && s.slug !== service.slug,
  ).slice(0, 3);

  return (
    <div>
      {/* Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-10 pb-16 sm:pt-14 sm:pb-20 space-y-8">
        <button
          type="button"
          onClick={() => onNavigate('/services')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#596B70] hover:text-[#103B3E] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All Dental Services
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#596B70]">
              <span className="font-medium tracking-[0.06em] text-[#164E52]">
                {service.category}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#C4A46B]">Editable Placeholder Template</span>
            </div>
            <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
              {service.title}
            </h1>
            <p className="text-base sm:text-[17px] text-[#596B70] leading-relaxed max-w-[54ch]">
              {service.intro}
            </p>
            <div className="pt-1 flex flex-wrap gap-3">
              <ClinicButton
                size="lg"
                onClick={() => onNavigate('/book-appointment')}
              >
                Book an Appointment
                <ArrowRight className="w-4 h-4" />
              </ClinicButton>
              {service.slug === 'emergency-dentistry' ? (
                <ClinicButton
                  variant="secondary"
                  size="lg"
                  onClick={() => onNavigate('/dental-emergency')}
                >
                  Urgent Care Notice
                </ClinicButton>
              ) : null}
            </div>
          </div>

          <div className="lg:col-span-6">
            <ClinicImage
              src={service.image.src}
              alt={service.image.alt}
              loading="eager"
              containerClassName="rounded-2xl aspect-[4/3] lg:h-full w-full border border-[#E4E9E5]"
              fallbackLabel={service.title}
            />
          </div>
        </div>
      </section>

      {/* Content Details */}
      <section className="bg-white border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 md:grid-cols-3 gap-10">
          <div className="space-y-4">
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E]">
              What this service involves
            </h2>
            <ul className="space-y-3 text-sm text-[#596B70] leading-relaxed">
              {service.involves.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E]">
              Who may benefit
            </h2>
            <ul className="space-y-3 text-sm text-[#596B70] leading-relaxed">
              {service.whoMayBenefit.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E]">
              What patients can expect
            </h2>
            <ul className="space-y-3 text-sm text-[#596B70] leading-relaxed">
              {service.whatToExpect.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-5 sm:px-6 pb-16">
          <div className="bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 text-xs text-[#596B70] leading-relaxed">
            General Information Notice: This page is an editable template providing general educational overview only. It does not guarantee clinical results, constitute medical advice, or confirm active availability until configured in your clinic’s Settings.
          </div>
        </div>
      </section>

      {/* Service FAQs */}
      {service.faqs.length > 0 ? (
        <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-4">
            <SectionHeader
              kicker="Questions"
              title={`${service.title} FAQs`}
              description="General answers regarding this consultation category."
            />
          </div>
          <div className="lg:col-span-8">
            <FaqAccordion faqs={service.faqs} />
          </div>
        </section>
      ) : null}

      {/* Related Categories */}
      <section className="bg-white border-t border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 space-y-8">
          <SectionHeader
            kicker="Explore Further"
            title="Other dental service templates"
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {related.map((item) => (
              <button
                key={item.slug}
                type="button"
                onClick={() => onNavigate(`/services/${item.slug}`)}
                className="text-left bg-[#FAF9F5] border border-[#E4E9E5] rounded-2xl p-6 hover:border-[#164E52]/35 transition-colors cursor-pointer space-y-2"
              >
                <p className="text-xs text-[#596B70]">{item.category}</p>
                <h3 className="font-editorial text-2xl text-[#103B3E]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  {item.shortDescription}
                </p>
              </button>
            ))}
          </div>
        </div>
      </section>

      <EditorialCtaBanner
        title={`Schedule a consultation about ${service.title.toLowerCase()}`}
        onPrimary={() => onNavigate('/book-appointment')}
      />
    </div>
  );
}
