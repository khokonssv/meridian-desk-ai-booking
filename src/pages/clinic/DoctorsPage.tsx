import {
  CLINIC_DENTISTS,
  type PublicRoute,
} from '../../data/clinicContent';
import {
  ClinicButton,
  DentistCard,
  EditorialCtaBanner,
} from '../../components/clinic/ClinicPrimitives';

interface DoctorsPageProps {
  onNavigate: (route: PublicRoute) => void;
}

export function DoctorsPage({ onNavigate }: DoctorsPageProps) {
  return (
    <div>
      {/* Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-12 sm:pt-16 sm:pb-16 space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
          <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
            Our Dentists
          </p>
        </div>
        <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] max-w-2xl [text-wrap:balance]">
          Dental professionals focused on calm, patient-first care
        </h1>
        <p className="text-base text-[#596B70] leading-relaxed max-w-[60ch]">
          Profiles below are clearly labeled editable placeholders. No dentist names, qualifications, specialties, or registration numbers are invented. Select any profile to preview its dedicated detail page.
        </p>
      </section>

      {/* Dentist Grid */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pb-20 sm:pb-24">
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

        <div className="mt-12 bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#103B3E]">
              Clinician Details Needed Before Launch
            </p>
            <p className="text-sm text-[#596B70] leading-relaxed max-w-2xl">
              Update dentist names, verified qualifications, registrations, spoken languages, and biographies inside <span className="font-mono-data text-xs">src/data/clinicContent.ts</span>.
            </p>
          </div>
          <ClinicButton
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/book-appointment')}
          >
            Book consultation
          </ClinicButton>
        </div>
      </section>

      <EditorialCtaBanner
        title="Schedule time with our dental team"
        onPrimary={() => onNavigate('/book-appointment')}
      />
    </div>
  );
}
