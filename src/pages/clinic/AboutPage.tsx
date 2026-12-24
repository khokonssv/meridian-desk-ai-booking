import { ArrowRight } from 'lucide-react';
import {
  CLINIC_BRAND,
  CLINIC_DENTISTS,
  CLINIC_IMAGES,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  EditorialCtaBanner,
  SectionHeader,
} from '../../components/clinic/ClinicPrimitives';

interface AboutPageProps {
  onNavigate: (route: PublicRoute) => void;
}

export function AboutPage({ onNavigate }: AboutPageProps) {
  return (
    <div>
      {/* 1. Editorial Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-16 sm:pt-16 sm:pb-24 space-y-12">
        <div className="max-w-3xl space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              About Our Practice
            </p>
          </div>
          <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
            Thoughtful dental care shaped around comfort and trust
          </h1>
          <p className="text-base sm:text-lg text-[#596B70] leading-relaxed max-w-[60ch]">
            {CLINIC_BRAND.missionStatement}
          </p>
        </div>

        <ClinicImage
          src={CLINIC_IMAGES.dentalTeamPortrait.src}
          alt={CLINIC_IMAGES.dentalTeamPortrait.alt}
          loading="eager"
          containerClassName="rounded-2xl aspect-[16/9] w-full border border-[#E4E9E5]"
          fallbackLabel="Dental practice team"
        />
      </section>

      {/* 2 & 3. Our Story & Our Approach */}
      <section className="bg-white border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Our Story
            </p>
            <h2 className="font-editorial text-3xl sm:text-4xl text-[#103B3E] leading-[1.15]">
              A space built for honest conversations
            </h2>
            <p className="text-[15px] text-[#596B70] leading-relaxed">
              {CLINIC_BRAND.aboutStory}
            </p>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Our Approach to Dental Care
            </p>
            <h2 className="font-editorial text-3xl sm:text-4xl text-[#103B3E] leading-[1.15]">
              Prevention, clarity, and unhurried visits
            </h2>
            <p className="text-[15px] text-[#596B70] leading-relaxed">
              {CLINIC_BRAND.careApproach}
            </p>
          </div>
        </div>
      </section>

      {/* 4. Our Values */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16">
          <div className="lg:col-span-4 space-y-4">
            <SectionHeader
              kicker="Our Values"
              title="What guides every appointment"
              description="Six commitments behind our calm clinical environment and patient communication."
            />
          </div>
          <div className="lg:col-span-8">
            <ol className="divide-y divide-[#E4E9E5] border-y border-[#E4E9E5]">
              {CLINIC_BRAND.values.map((val) => (
                <li
                  key={val.index}
                  className="py-5 sm:py-6 flex items-baseline gap-5"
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
          </div>
        </div>
      </section>

      {/* 5. Our Clinic Environment */}
      <section className="bg-[#DCEAE3]/40 border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-12">
          <SectionHeader
            kicker="Our Clinic Environment"
            title="Natural light, warm materials, and quiet suites"
            description="Every room is thoughtfully designed to feel calmer and more welcoming than a traditional clinical waiting room."
          />
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7">
              <ClinicImage
                src={CLINIC_IMAGES.receptionInterior.src}
                alt={CLINIC_IMAGES.receptionInterior.alt}
                containerClassName="rounded-2xl aspect-[16/10] w-full h-full border border-[#E4E9E5]"
                fallbackLabel="Dental clinic reception lounge"
              />
            </div>
            <div className="md:col-span-5">
              <ClinicImage
                src={CLINIC_IMAGES.dentalTreatmentSuite.src}
                alt={CLINIC_IMAGES.dentalTreatmentSuite.alt}
                containerClassName="rounded-2xl aspect-[4/3] md:aspect-auto md:h-full w-full border border-[#E4E9E5]"
                fallbackLabel="Dental treatment suite"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 6. Patient Comfort & Team Preview */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-12">
        <div className="max-w-xl space-y-5">
          <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
            Patient Comfort &amp; Team
          </p>
          <h2 className="font-editorial text-3xl sm:text-4xl text-[#103B3E] leading-[1.15] [text-wrap:balance]">
            Friendly clinicians ready to listen at your pace
          </h2>
          <p className="text-[15px] text-[#596B70] leading-relaxed">
            Whether it is a routine checkup, a first visit for a child, or a longer consultation, our team prioritizes calm pacing and clear answers. View our editable dentist directory to learn more.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <ClinicButton
              variant="secondary"
              onClick={() => onNavigate('/dentists')}
            >
              Meet our dentists
              <ArrowRight className="w-4 h-4" />
            </ClinicButton>
            <ClinicButton
              variant="secondary"
              onClick={() => onNavigate('/new-patients')}
            >
              New patient guide
            </ClinicButton>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:w-[440px] shrink-0">
          {CLINIC_DENTISTS.filter((d) => d.image).map((doc) => (
            <ClinicImage
              key={doc.id}
              src={doc.image!.src}
              alt={doc.image!.alt}
              containerClassName="rounded-2xl aspect-[3/4] w-full border border-[#E4E9E5]"
              className="object-top"
              fallbackLabel={doc.displayName}
            />
          ))}
        </div>
      </section>

      <EditorialCtaBanner
        image={CLINIC_IMAGES.dentalFamilyCare}
        onPrimary={() => onNavigate('/book-appointment')}
      />
    </div>
  );
}
