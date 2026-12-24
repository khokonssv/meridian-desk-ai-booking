import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Clock,
  User,
} from 'lucide-react';
import type { FaqItem, ServiceItem } from '../../types';
import type {
  DentalServiceTemplate,
  DentistPlaceholder,
  TestimonialPlaceholder,
} from '../../data/clinicContent';
import { ClinicImage } from './ClinicImage';

interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghostLight' | 'gold';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  type?: 'button' | 'submit';
  fullWidth?: boolean;
  disabled?: boolean;
}

export function ClinicButton({
  children,
  onClick,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  fullWidth = false,
  disabled = false,
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#164E52] focus-visible:ring-offset-2';

  const variants = {
    primary: 'bg-[#164E52] text-white hover:bg-[#103B3E]',
    secondary:
      'bg-transparent text-[#164E52] border border-[#164E52]/30 hover:border-[#164E52] hover:bg-[#DCEAE3]/40',
    ghostLight:
      'bg-transparent text-white border border-white/35 hover:border-white hover:bg-white/10',
    gold: 'bg-[#C4A46B] text-[#103B3E] hover:bg-[#b59459]',
  };

  const sizes = {
    sm: 'px-4 py-2 text-xs min-h-[38px]',
    md: 'px-5 py-2.5 text-sm min-h-[42px]',
    lg: 'px-6 py-3 text-sm min-h-[46px]',
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${variants[variant]} ${sizes[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {children}
    </button>
  );
}

interface SectionHeaderProps {
  kicker?: string;
  title: string;
  description?: string;
  align?: 'left' | 'center';
  light?: boolean;
  action?: ReactNode;
}

export function SectionHeader({
  kicker,
  title,
  description,
  align = 'left',
  light = false,
  action,
}: SectionHeaderProps) {
  const centered = align === 'center';
  return (
    <div
      className={`flex flex-col ${
        centered
          ? 'items-center text-center mx-auto max-w-2xl'
          : 'md:flex-row md:items-end md:justify-between gap-6'
      }`}
    >
      <div className={centered ? 'space-y-3' : 'space-y-3 max-w-2xl'}>
        {kicker ? (
          <p
            className={`text-xs font-medium tracking-[0.06em] ${
              light ? 'text-[#C4A46B]' : 'text-[#164E52]'
            }`}
          >
            {kicker}
          </p>
        ) : null}
        <h2
          className={`font-editorial text-3xl sm:text-4xl tracking-tight leading-[1.14] [text-wrap:balance] ${
            light ? 'text-white' : 'text-[#103B3E]'
          }`}
        >
          {title}
        </h2>
        {description ? (
          <p
            className={`text-[15px] sm:text-base leading-relaxed ${
              light ? 'text-white/80' : 'text-[#596B70]'
            }`}
          >
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

interface ServiceCardProps {
  service: ServiceItem;
  index: number;
  onLearnMore: () => void;
  onBook: () => void;
}

export function ServiceCard({
  service,
  index,
  onLearnMore,
  onBook,
}: ServiceCardProps) {
  const indexLabel = String(index + 1).padStart(2, '0');
  return (
    <article className="group bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6 transition-colors duration-200 hover:border-[#164E52]/35">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4 text-xs text-[#596B70]">
          <span className="font-mono-data text-[#C4A46B]">{indexLabel}</span>
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#164E52]" strokeWidth={1.6} />
            {service.duration}
          </span>
        </div>

        <div className="space-y-2">
          <h3 className="font-editorial text-2xl text-[#103B3E] leading-snug">
            {service.name}
          </h3>
          <p className="text-sm text-[#596B70] leading-relaxed">
            {service.description}
          </p>
        </div>

        <p className="text-xs text-[#596B70] pt-2 border-t border-[#E4E9E5]">
          {service.priceLabel}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onLearnMore}
          className="text-sm font-medium text-[#596B70] hover:text-[#103B3E] transition-colors cursor-pointer"
        >
          Learn more
        </button>
        <button
          type="button"
          onClick={onBook}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#164E52] hover:text-[#103B3E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Book visit
          <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
        </button>
      </div>
    </article>
  );
}

interface DentalServiceCardProps {
  service: DentalServiceTemplate;
  onLearnMore?: () => void;
  onBook: () => void;
}

export function DentalServiceCard({
  service,
  onLearnMore,
  onBook,
}: DentalServiceCardProps) {
  return (
    <article className="group bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden flex flex-col justify-between transition-colors duration-200 hover:border-[#164E52]/35">
      <div>
        <ClinicImage
          src={service.image.src}
          alt={service.image.alt}
          containerClassName="aspect-[16/10] w-full"
          fallbackLabel={service.title}
        />
        <div className="p-6 space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#596B70]">
            <span>{service.category}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#C4A46B]">Editable Placeholder</span>
          </div>
          <h3 className="font-editorial text-2xl text-[#103B3E] leading-snug">
            {service.title}
          </h3>
          <p className="text-sm text-[#596B70] leading-relaxed">
            {service.shortDescription}
          </p>
        </div>
      </div>

      <div className="px-6 pb-6 pt-3 border-t border-[#E4E9E5] flex items-center justify-between gap-3">
        {service.hasDetailPage && onLearnMore ? (
          <button
            type="button"
            onClick={onLearnMore}
            className="text-sm font-medium text-[#596B70] hover:text-[#103B3E] transition-colors cursor-pointer"
          >
            Learn more
          </button>
        ) : (
          <span className="text-xs text-[#596B70]">Confirm in Settings</span>
        )}
        <button
          type="button"
          onClick={onBook}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#164E52] hover:text-[#103B3E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Book appointment
          <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
        </button>
      </div>
    </article>
  );
}

interface DoctorCardProps {
  dentist: DentistPlaceholder;
  onViewProfile: () => void;
  onBook: () => void;
}

export function DentistCard({
  dentist,
  onViewProfile,
  onBook,
}: DoctorCardProps) {
  return (
    <article className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden flex flex-col">
      {dentist.image ? (
        <ClinicImage
          src={dentist.image.src}
          alt={dentist.image.alt}
          containerClassName="aspect-[4/5] w-full"
          className="object-top"
          fallbackLabel={dentist.displayName}
        />
      ) : (
        <div className="aspect-[4/5] w-full bg-[#DCEAE3]/45 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-full border border-[#164E52]/20 bg-[#FAF9F5] flex items-center justify-center mb-4">
            <User className="w-7 h-7 text-[#164E52]/60" strokeWidth={1.5} />
          </div>
          <p className="text-xs font-medium text-[#164E52]">Editable Team Slot</p>
          <p className="text-xs text-[#596B70] mt-1.5 max-w-[22ch] leading-relaxed">
            Add portrait photography and verified dentist details when ready.
          </p>
        </div>
      )}

      <div className="p-6 flex-1 flex flex-col justify-between gap-5">
        <div className="space-y-2">
          <p className="text-xs text-[#596B70]">{dentist.qualification}</p>
          <h3 className="font-editorial text-2xl text-[#103B3E] leading-snug">
            {dentist.displayName}
          </h3>
          <p className="text-xs font-medium text-[#164E52]">{dentist.specialty}</p>
          <p className="text-sm text-[#596B70] leading-relaxed pt-1">
            {dentist.shortBio}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#E4E9E5]">
          <button
            type="button"
            onClick={onViewProfile}
            className="text-sm font-medium text-[#164E52] hover:text-[#103B3E] transition-colors cursor-pointer"
          >
            View profile
          </button>
          <button
            type="button"
            onClick={onBook}
            className="inline-flex items-center gap-1 text-sm font-medium text-[#596B70] hover:text-[#103B3E] transition-colors cursor-pointer"
          >
            Book visit
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function TestimonialCard({
  testimonial,
}: {
  testimonial: TestimonialPlaceholder;
}) {
  return (
    <article className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
      <div className="space-y-4">
        <span
          className="font-editorial text-4xl leading-none text-[#C4A46B] block"
          aria-hidden="true"
        >
          “
        </span>
        <p className="text-base sm:text-lg text-[#103B3E] leading-relaxed font-editorial">
          {testimonial.quote}
        </p>
      </div>
      <div className="pt-4 border-t border-[#E4E9E5] space-y-0.5">
        <p className="text-sm font-medium text-[#103B3E]">
          {testimonial.attribution}
        </p>
        <p className="text-xs text-[#596B70]">{testimonial.context}</p>
      </div>
    </article>
  );
}

export function TestimonialSlider({
  testimonials,
}: {
  testimonials: TestimonialPlaceholder[];
}) {
  const [index, setIndex] = useState(0);
  const current = testimonials[index];

  const prev = () =>
    setIndex((i) => (i - 1 + testimonials.length) % testimonials.length);
  const next = () => setIndex((i) => (i + 1) % testimonials.length);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8">
          <TestimonialCard testimonial={current} />
        </div>
        <div className="lg:col-span-4 bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Demonstration Content
            </p>
            <p className="text-sm text-[#596B70] leading-relaxed">
              No genuine patient reviews have been supplied yet. Replace these sample cards with verified, consented testimonials prior to publishing.
            </p>
          </div>
          <div className="flex items-center justify-between pt-4 border-t border-[#164E52]/15">
            <span className="font-mono-data text-xs text-[#103B3E]">
              {String(index + 1).padStart(2, '0')} /{' '}
              {String(testimonials.length).padStart(2, '0')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={prev}
                aria-label="Previous testimonial"
                className="w-10 h-10 rounded-lg border border-[#164E52]/25 bg-white text-[#103B3E] flex items-center justify-center hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next testimonial"
                className="w-10 h-10 rounded-lg border border-[#164E52]/25 bg-white text-[#103B3E] flex items-center justify-center hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FaqAccordion({ faqs }: { faqs: FaqItem[] }) {
  const [openId, setOpenId] = useState<string | null>(faqs[0]?.id || null);

  return (
    <div className="divide-y divide-[#E4E9E5] border-t border-b border-[#E4E9E5]">
      {faqs.map((faq) => {
        const isOpen = openId === faq.id;
        return (
          <div key={faq.id}>
            <button
              type="button"
              onClick={() => setOpenId(isOpen ? null : faq.id)}
              aria-expanded={isOpen}
              className="w-full py-5 flex items-center justify-between gap-6 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#164E52] rounded-sm"
            >
              <span className="font-editorial text-lg sm:text-xl text-[#103B3E] leading-snug">
                {faq.question}
              </span>
              <ChevronDown
                className={`w-5 h-5 text-[#164E52] shrink-0 transition-transform duration-200 ${
                  isOpen ? 'rotate-180' : ''
                }`}
                strokeWidth={1.6}
              />
            </button>
            {isOpen ? (
              <div className="pb-6 pr-8 sm:pr-14 text-sm sm:text-[15px] text-[#596B70] leading-relaxed max-w-3xl">
                {faq.answer}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

interface EditorialCtaBannerProps {
  title?: string;
  description?: string;
  primaryLabel?: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  image?: { src: string; alt: string };
}

export function EditorialCtaBanner({
  title = 'Ready to begin your next dental visit?',
  description = 'Check live appointment availability online or send our clinic team a request. Every submission receives clear next steps.',
  primaryLabel = 'Book an Appointment',
  onPrimary,
  secondaryLabel,
  onSecondary,
  image,
}: EditorialCtaBannerProps) {
  return (
    <section className="bg-[#103B3E] text-white">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20">
        {image ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-5">
              <div className="w-10 h-px bg-[#C4A46B]" aria-hidden="true" />
              <h2 className="font-editorial text-3xl sm:text-4xl text-white leading-[1.15] [text-wrap:balance]">
                {title}
              </h2>
              <p className="text-[15px] sm:text-base text-white/80 leading-relaxed max-w-xl">
                {description}
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <ClinicButton variant="gold" size="lg" onClick={onPrimary}>
                  {primaryLabel}
                  <ArrowRight className="w-4 h-4" />
                </ClinicButton>
                {secondaryLabel && onSecondary ? (
                  <ClinicButton variant="ghostLight" size="lg" onClick={onSecondary}>
                    {secondaryLabel}
                  </ClinicButton>
                ) : null}
              </div>
            </div>
            <div className="lg:col-span-6">
              <ClinicImage
                src={image.src}
                alt={image.alt}
                containerClassName="rounded-2xl aspect-[16/10] w-full border border-white/15"
                fallbackLabel="Dental clinic care"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="space-y-3 max-w-2xl">
              <div className="w-10 h-px bg-[#C4A46B]" aria-hidden="true" />
              <h2 className="font-editorial text-3xl sm:text-4xl text-white leading-[1.15] [text-wrap:balance]">
                {title}
              </h2>
              <p className="text-[15px] sm:text-base text-white/80 leading-relaxed max-w-xl">
                {description}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <ClinicButton variant="gold" size="lg" onClick={onPrimary}>
                {primaryLabel}
                <ArrowRight className="w-4 h-4" />
              </ClinicButton>
              {secondaryLabel && onSecondary ? (
                <ClinicButton variant="ghostLight" size="lg" onClick={onSecondary}>
                  {secondaryLabel}
                </ClinicButton>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
