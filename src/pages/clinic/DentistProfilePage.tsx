import { ArrowLeft, ArrowRight, User } from 'lucide-react';
import {
  CLINIC_DENTISTS,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  ClinicButton,
  EditorialCtaBanner,
} from '../../components/clinic/ClinicPrimitives';

interface DentistProfilePageProps {
  id: string;
  onNavigate: (route: PublicRoute) => void;
}

export function DentistProfilePage({ id, onNavigate }: DentistProfilePageProps) {
  const dentist =
    CLINIC_DENTISTS.find((d) => d.id === id) || CLINIC_DENTISTS[0];

  return (
    <div>
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-10 pb-20 sm:pt-14 sm:pb-24 space-y-10">
        <button
          type="button"
          onClick={() => onNavigate('/dentists')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#596B70] hover:text-[#103B3E] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Our Dentists
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-5">
            {dentist.image ? (
              <ClinicImage
                src={dentist.image.src}
                alt={dentist.image.alt}
                loading="eager"
                containerClassName="rounded-2xl aspect-[3/4] w-full border border-[#E4E9E5]"
                className="object-top"
                fallbackLabel={dentist.displayName}
              />
            ) : (
              <div className="rounded-2xl aspect-[3/4] w-full bg-[#DCEAE3]/45 border border-[#E4E9E5] flex flex-col items-center justify-center p-10 text-center">
                <div className="w-20 h-20 rounded-full border border-[#164E52]/20 bg-[#FAF9F5] flex items-center justify-center mb-4">
                  <User className="w-9 h-9 text-[#164E52]/60" strokeWidth={1.5} />
                </div>
                <p className="text-sm font-medium text-[#164E52]">
                  Editable Portrait Placeholder
                </p>
                <p className="text-xs text-[#596B70] mt-2 max-w-[26ch] leading-relaxed">
                  Add a verified practitioner headshot once available.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-8">
            <div className="space-y-3">
              <p className="text-xs text-[#C4A46B] font-medium">
                {dentist.qualification}
              </p>
              <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1]">
                {dentist.displayName}
              </h1>
              <p className="text-base font-medium text-[#164E52]">
                {dentist.specialty}
              </p>
            </div>

            <div className="space-y-3 pt-6 border-t border-[#E4E9E5]">
              <h2 className="font-editorial text-2xl text-[#103B3E]">Biography</h2>
              <p className="text-[15px] text-[#596B70] leading-relaxed">
                {dentist.fullBio}
              </p>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-6 border-t border-[#E4E9E5] text-sm">
              <div>
                <dt className="text-xs text-[#596B70]">Focus Areas (Placeholder)</dt>
                <dd className="mt-2 space-y-1 text-[#103B3E]">
                  {dentist.focusAreasPlaceholder.map((area) => (
                    <p key={area}>{area}</p>
                  ))}
                </dd>
              </div>
              <div className="space-y-4">
                <div>
                  <dt className="text-xs text-[#596B70]">Languages</dt>
                  <dd className="mt-1 text-[#103B3E]">
                    {dentist.languagesPlaceholder}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#596B70]">Registration / License</dt>
                  <dd className="mt-1 text-[#103B3E]">
                    {dentist.registrationPlaceholder}
                  </dd>
                </div>
              </div>
            </dl>

            <div className="pt-4 flex flex-wrap gap-3">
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
                onClick={() => onNavigate('/dentists')}
              >
                All Team Profiles
              </ClinicButton>
            </div>
          </div>
        </div>
      </section>

      <EditorialCtaBanner onPrimary={() => onNavigate('/book-appointment')} />
    </div>
  );
}
