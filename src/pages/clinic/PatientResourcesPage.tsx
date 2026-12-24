import { ArrowRight } from 'lucide-react';
import {
  DENTAL_FAQS,
  PATIENT_RESOURCE_TOPICS,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  EditorialCtaBanner,
  FaqAccordion,
  SectionHeader,
} from '../../components/clinic/ClinicPrimitives';

interface PatientResourcesPageProps {
  onNavigate: (route: PublicRoute) => void;
}

export function PatientResourcesPage({
  onNavigate,
}: PatientResourcesPageProps) {
  return (
    <div>
      {/* Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-14 sm:pt-16 sm:pb-20 space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
          <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
            Patient Resources
          </p>
        </div>
        <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] max-w-2xl [text-wrap:balance]">
          Clear guidance for everyday oral health
        </h1>
        <p className="text-base text-[#596B70] leading-relaxed max-w-[60ch]">
          Browse general oral hygiene basics, visit preparation tips, and common dental questions. All articles are general educational content and are not a substitute for an individual dental examination.
        </p>
      </section>

      {/* Education Grid */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pb-20 sm:pb-24 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          {PATIENT_RESOURCE_TOPICS.map((topic) => (
            <article
              key={topic.id}
              className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <ClinicImage
                  src={topic.image.src}
                  alt={topic.image.alt}
                  containerClassName="aspect-[16/10] w-full"
                  fallbackLabel={topic.title}
                />
                <div className="p-6 space-y-2.5">
                  <p className="text-xs text-[#164E52] font-medium">
                    {topic.category}
                  </p>
                  <h2 className="font-editorial text-2xl text-[#103B3E] leading-snug">
                    {topic.title}
                  </h2>
                  <p className="text-sm text-[#596B70] leading-relaxed">
                    {topic.description}
                  </p>
                </div>
              </div>
              <div className="px-6 pb-6 pt-3 border-t border-[#E4E9E5]">
                <button
                  type="button"
                  onClick={() => onNavigate('/book-appointment')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#164E52] hover:text-[#103B3E] cursor-pointer"
                >
                  Ask during a consultation
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>

        {/* Downloadable Forms Placeholder */}
        <div className="bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="font-editorial text-2xl text-[#103B3E]">
              Patient Forms &amp; Downloadable Guides
            </h2>
            <p className="text-sm text-[#596B70] leading-relaxed">
              No downloadable PDF forms have been uploaded yet. Visit the New Patients page to preview our frontend-only intake form templates.
            </p>
          </div>
          <ClinicButton
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/new-patients')}
          >
            View form previews
          </ClinicButton>
        </div>
      </section>

      {/* FAQs */}
      <section className="bg-white border-t border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-4">
            <SectionHeader
              kicker="Dental FAQs"
              title="Common patient questions"
              description="General information only. Always consult a qualified dentist about specific symptoms or treatments."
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
