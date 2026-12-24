export type StaticPublicRoute =
  | '/'
  | '/about'
  | '/services'
  | '/dentists'
  | '/new-patients'
  | '/patient-resources'
  | '/contact'
  | '/dental-emergency'
  | '/privacy'
  | '/terms'
  | '/book-appointment'
  | '/doctor'
  | '/admin';

export type PublicRoute =
  | StaticPublicRoute
  | `/services/${string}`
  | `/dentists/${string}`;

export const CLINIC_IMAGES = {
  dentalHeroSmile: {
    src: '/src/assets/images/dental_hero_smile_1798038199075.jpg',
    alt: 'Smiling patient speaking comfortably with a dentist in a sunlit modern dental studio',
  },
  dentalTreatmentSuite: {
    src: '/src/assets/images/dental_treatment_suite_1798038201104.jpg',
    alt: 'Serene modern dental treatment room with natural daylight and soft sage chair',
  },
  dentalConsultationCare: {
    src: '/src/assets/images/dental_consultation_care_1798038197549.jpg',
    alt: 'Dentist reviewing a treatment plan on a tablet with a smiling patient',
  },
  dentalFamilyCare: {
    src: '/src/assets/images/dental_family_care_1798038201428.jpg',
    alt: 'Parent and young child smiling comfortably with a welcoming family dentist',
  },
  dentalHygieneDetail: {
    src: '/src/assets/images/dental_hygiene_detail_1798038202208.jpg',
    alt: 'Minimalist ceramic rinse cup, sage linen towel, and glass carafe in a sunlit dental suite',
  },
  dentalTeamPortrait: {
    src: '/src/assets/images/dental_team_portrait_1798038202504.jpg',
    alt: 'Dental care team collaborating warmly inside a sunlit clinic hallway',
  },
  receptionInterior: {
    src: '/src/assets/images/clinic_reception_interior_1798037711446.jpg',
    alt: 'Modern dental clinic reception desk and calm sunlit waiting lounge',
  },
  consultationRoom: {
    src: '/src/assets/images/clinic_consultation_room_1798037712747.jpg',
    alt: 'Bright private consultation room with pale oak furnishings and soft daylight',
  },
  doctorPortraitOne: {
    src: '/src/assets/images/clinic_doctor_portrait_one_1798037713627.jpg',
    alt: 'Editorial portrait placeholder for a dental practitioner profile',
  },
  doctorPortraitTwo: {
    src: '/src/assets/images/clinic_doctor_portrait_two_1798037713226.jpg',
    alt: 'Editorial portrait placeholder for a senior dentist profile',
  },
  patientCareTeam: {
    src: '/src/assets/images/clinic_patient_care_team_1798037712477.jpg',
    alt: 'Two healthcare clinicians reviewing patient care notes together in morning light',
  },
  heroConsultation: {
    src: '/src/assets/images/clinic_hero_consultation_1798037712132.jpg',
    alt: 'Attentive clinician listening warmly to a patient during a calm consultation',
  },
} as const;

export const CLINIC_BRAND = {
  displayName: 'Meridian Desk',
  footerSummary:
    'A calm, patient-centered dental clinic website designed around comfortable visits, clear treatment communication, and straightforward online appointment scheduling.',
  heroKicker: 'COMPASSIONATE DENTAL CARE',
  heroHeadline: 'A Healthier Smile Starts Here.',
  heroDescription:
    'Experience gentle, personalized dentistry in a bright, modern clinic—supported by attentive communication, calm surroundings, and simple online scheduling.',
  trustHighlights: [
    {
      title: 'Personalized Dental Care',
      description: 'Every appointment starts by listening to your goals, history, and comfort preferences.',
    },
    {
      title: 'Modern Dental Technology',
      description: 'Thoughtfully equipped treatment rooms supporting clear diagnostics and calm visits.',
    },
    {
      title: 'Comfortable Patient Experience',
      description: 'Quiet, naturally lit spaces designed to make routine and restorative visits feel unhurried.',
    },
    {
      title: 'Care for the Whole Family',
      description: 'Welcoming care conversations structured for adults, seniors, and younger patients alike.',
    },
  ],
  aboutStory:
    'Update this section with your practice’s authentic story—why your dental team came together, the community you serve, and the standards that guide every appointment. No founding date, history, or awards are assumed here.',
  missionStatement:
    'To deliver gentle, transparent, and well-coordinated dental care that helps every patient understand their options and feel comfortable at every visit.',
  careApproach:
    'We favor clear explanations over rushed appointments, preventive habits over reactive care, and collaborative treatment planning tailored to each patient’s comfort and schedule.',
  values: [
    {
      index: '01',
      title: 'Experienced Dental Professionals',
      description: 'Attentive clinicians dedicated to respectful listening and ongoing clarity throughout your visit.',
    },
    {
      index: '02',
      title: 'Personalized Treatment Planning',
      description: 'Options, timing, and fee notes discussed plainly so you can make informed decisions.',
    },
    {
      index: '03',
      title: 'Patient Comfort',
      description: 'Calm, daylight-filled treatment suites designed to minimize stress and rushing.',
    },
    {
      index: '04',
      title: 'Modern Dental Environment',
      description: 'Clean, thoughtfully organized spaces pairing warm materials with dependable clinical standards.',
    },
    {
      index: '05',
      title: 'Clear Communication',
      description: 'Straightforward booking policies, timely acknowledgements, and consent-based follow-ups.',
    },
    {
      index: '06',
      title: 'Convenient Appointment Scheduling',
      description: 'Check live Google Calendar availability and send appointment requests online anytime.',
    },
  ],
  patientJourney: [
    {
      step: '01',
      title: 'Book Your Visit',
      description: 'Select an available appointment slot online or submit a request through our booking page.',
    },
    {
      step: '02',
      title: 'Meet Your Dentist',
      description: 'Share your questions, dental history, and comfort preferences during an unhurried conversation.',
    },
    {
      step: '03',
      title: 'Discuss Your Treatment Plan',
      description: 'Review observations, general options, and clear next steps before deciding on any care.',
    },
    {
      step: '04',
      title: 'Start Your Smile Journey',
      description: 'Move forward at a comfortable pace with ongoing preventive guidance and optional reminders.',
    },
  ],
  contactMeta: {
    phone: '',
    email: '',
    emergencyPhone: '',
    address: '',
    mapEmbedUrl: '',
    socialLinks: [] as Array<{ label: string; href: string }>,
    note: 'Add your verified clinic phone number, email address, street address, and emergency contact details in clinicContent.ts before publishing.',
  },
} as const;

export interface DentalServiceTemplate {
  slug: string;
  title: string;
  category: 'Preventive & General' | 'Cosmetic' | 'Restorative' | 'Specialty & Urgent';
  shortDescription: string;
  intro: string;
  involves: string[];
  whoMayBenefit: string[];
  whatToExpect: string[];
  faqs: Array<{ id: string; question: string; answer: string }>;
  image: { src: string; alt: string };
  hasDetailPage: boolean;
  isPlaceholder: boolean;
}

/**
 * Editable dental service catalog templates.
 * Only mark a service as confirmed once your clinic configures it in Settings.
 */
export const DENTAL_SERVICE_CATALOG: DentalServiceTemplate[] = [
  {
    slug: 'general-dentistry',
    title: 'General Dentistry',
    category: 'Preventive & General',
    shortDescription: 'Routine examinations, oral health checkups, and personalized preventive care plans.',
    intro:
      'General dentistry forms the foundation of long-term oral health, combining regular checkups with practical guidance tailored to your daily routine.',
    involves: [
      'Comprehensive oral and gum health evaluations',
      'Discussion of tooth sensitivity, comfort, or bite concerns',
      'Personalized preventive maintenance schedules',
    ],
    whoMayBenefit: [
      'New patients seeking a baseline dental examination',
      'Adults and families maintaining routine preventive checkups',
      'Anyone experiencing mild changes in oral comfort',
    ],
    whatToExpect: [
      'A calm conversation about your dental history and goals',
      'A gentle visual examination and clear explanation of findings',
      'Time to ask questions about recommended next steps',
    ],
    faqs: [
      {
        id: 'gd-1',
        question: 'How often should I schedule a general dental checkup?',
        answer: 'Many patients visit every six months, though your dentist may recommend a different schedule based on individual oral health needs.',
      },
      {
        id: 'gd-2',
        question: 'Is this service confirmed on our live booking menu?',
        answer: 'This template page is an editable placeholder until your clinic adds or confirms the service in Settings.',
      },
    ],
    image: CLINIC_IMAGES.dentalConsultationCare,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'cosmetic-dentistry',
    title: 'Cosmetic Dentistry',
    category: 'Cosmetic',
    shortDescription: 'Thoughtful smile consultations exploring appearance-focused treatment options.',
    intro:
      'Cosmetic consultations focus on understanding what you would like to change about your smile and reviewing realistic, conservative options together.',
    involves: [
      'One-on-one smile goals conversation',
      'Discussion of color, shape, symmetry, and tooth health',
      'Review of suitability, care requirements, and timelines',
    ],
    whoMayBenefit: [
      'Patients interested in exploring subtle smile refinements',
      'Individuals with minor chipping, spacing, or discoloration concerns',
      'Anyone seeking clear information before choosing treatment',
    ],
    whatToExpect: [
      'Open discussion without pressure or rushed recommendations',
      'Clear explanation of suitable options and general maintenance',
      'Written notes summarizing your questions and next steps',
    ],
    faqs: [
      {
        id: 'cd-1',
        question: 'Are cosmetic outcomes guaranteed?',
        answer: 'No. Individual results vary based on tooth structure, oral health, and care habits. Your dentist will discuss realistic expectations during consultation.',
      },
    ],
    image: CLINIC_IMAGES.dentalHeroSmile,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'teeth-whitening',
    title: 'Teeth Whitening',
    category: 'Cosmetic',
    shortDescription: 'Professionally guided brightening consultations tailored to tooth sensitivity.',
    intro:
      'In-clinic and dentist-guided whitening options begin with checking enamel and gum health to help patients choose a comfortable approach.',
    involves: [
      'Assessment of existing restorations and enamel suitability',
      'Discussion of sensitivity management and expectations',
      'Guidance on post-whitening oral care habits',
    ],
    whoMayBenefit: [
      'Adults looking to address gradual surface staining',
      'Patients wanting professional guidance rather than guesswork',
    ],
    whatToExpect: [
      'A brief oral health check prior to discussing whitening options',
      'Honest guidance about what natural shades can be achieved',
    ],
    faqs: [
      {
        id: 'tw-1',
        question: 'Will teeth whitening work on crowns or fillings?',
        answer: 'Whitening products generally affect natural tooth enamel only. Your dentist can discuss matching options if you have visible restorations.',
      },
    ],
    image: CLINIC_IMAGES.dentalHygieneDetail,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'dental-implants',
    title: 'Dental Implants',
    category: 'Restorative',
    shortDescription: 'Restorative consultation options for replacing missing teeth comfortably.',
    intro:
      'Dental implant consultations help patients understand how missing teeth can be addressed, including timeline, healing steps, and alternative options.',
    involves: [
      'Evaluation of gum health and surrounding teeth',
      'Clear overview of multi-stage restorative timelines',
      'Comparison with bridges, dentures, or monitoring options',
    ],
    whoMayBenefit: [
      'Adults exploring long-term tooth replacement options',
      'Patients comparing fixed and removable dental restorations',
    ],
    whatToExpect: [
      'A detailed Q&A session covering suitability and care requirements',
      'Step-by-step review before deciding whether to proceed',
    ],
    faqs: [
      {
        id: 'di-1',
        question: 'Is everyone a candidate for dental implants?',
        answer: 'Suitability depends on overall health, gum condition, and bone support. An in-person dental evaluation is always required.',
      },
    ],
    image: CLINIC_IMAGES.dentalTreatmentSuite,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'dental-crowns',
    title: 'Dental Crowns & Bridges',
    category: 'Restorative',
    shortDescription: 'Custom restorative consultations supporting strength, function, and natural appearance.',
    intro:
      'Crowns and bridges help protect weakened teeth or span gaps from missing teeth, carefully planned around bite comfort and appearance.',
    involves: [
      'Assessment of tooth strength and existing restorations',
      'Discussion of material options and general longevity factors',
      'Comfort-focused preparation and follow-up overview',
    ],
    whoMayBenefit: [
      'Patients with worn, cracked, or heavily restored teeth',
      'Individuals reviewing options for replacing one or more teeth',
    ],
    whatToExpect: [
      'Clear explanation of each visit stage and daily care tips',
      'Transparent fee discussion prior to scheduling treatment',
    ],
    faqs: [
      {
        id: 'dc-1',
        question: 'How should I care for a dental crown or bridge?',
        answer: 'Routine brushing, gentle flossing around restoration margins, and regular dental checkups help maintain surrounding teeth and gums.',
      },
    ],
    image: CLINIC_IMAGES.consultationRoom,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'root-canal',
    title: 'Root Canal Treatment',
    category: 'Restorative',
    shortDescription: 'Gentle evaluation and comfort-focused care conversations for tooth discomfort.',
    intro:
      'When inner tooth tissue becomes irritated or infected, a calm evaluation helps clarify whether root canal therapy or another option is appropriate.',
    involves: [
      'Careful evaluation of tooth sensitivity or discomfort',
      'Clear explanation of comfort measures and treatment steps',
      'Discussion of post-visit protection and follow-up care',
    ],
    whoMayBenefit: [
      'Patients advised to evaluate a tender or deeply restored tooth',
      'Individuals seeking gentle, well-explained treatment options',
    ],
    whatToExpect: [
      'Unhurried explanation before any procedure is recommended',
      'Step-by-step guidance on recovery comfort and follow-up checks',
    ],
    faqs: [
      {
        id: 'rc-1',
        question: 'What if I am experiencing severe swelling or fever?',
        answer: 'Please contact urgent medical or dental services promptly rather than waiting for a standard online appointment request.',
      },
    ],
    image: CLINIC_IMAGES.heroConsultation,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'orthodontics',
    title: 'Orthodontics',
    category: 'Specialty & Urgent',
    shortDescription: 'Alignment and bite consultations reviewing suitable orthodontic pathways.',
    intro:
      'Orthodontic evaluations help patients understand tooth alignment, jaw comfort, and available alignment options suited to their goals.',
    involves: [
      'Assessment of tooth spacing, crowding, and bite balance',
      'Discussion of orthodontic timelines and maintenance',
      'Guidance on retainer care and hygiene during alignment',
    ],
    whoMayBenefit: [
      'Teens and adults interested in bite comfort or tooth alignment',
      'Patients seeking an initial orthodontic assessment',
    ],
    whatToExpect: [
      'Collaborative conversation reviewing realistic timelines',
      'Plain-language summary of hygiene habits during care',
    ],
    faqs: [
      {
        id: 'or-1',
        question: 'Can adults explore orthodontic consultations?',
        answer: 'Yes. Many adults inquire about alignment consultations; suitability depends on overall tooth and gum health.',
      },
    ],
    image: CLINIC_IMAGES.patientCareTeam,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'dental-cleaning',
    title: 'Dental Cleaning & Prevention',
    category: 'Preventive & General',
    shortDescription: 'Thorough hygiene visits and practical home-care habits for healthy gums.',
    intro:
      'Routine professional cleanings remove buildup in hard-to-reach areas and pair with calm, practical tips for brushing and flossing at home.',
    involves: [
      'Gentle removal of surface plaque and tartar buildup',
      'Gum wellness check and brushing technique guidance',
      'Individualized recall interval planning',
    ],
    whoMayBenefit: [
      'Patients keeping up with regular preventive hygiene visits',
      'Anyone seeking tailored flossing and brushing tips',
    ],
    whatToExpect: [
      'A calm, gentle cleaning tailored to your comfort level',
      'Practical daily care recommendations without judgment',
    ],
    faqs: [
      {
        id: 'cl-1',
        question: 'What if I have sensitive gums during cleanings?',
        answer: 'Let your hygienist or dentist know before beginning so the visit can proceed comfortably with pauses as needed.',
      },
    ],
    image: CLINIC_IMAGES.dentalHygieneDetail,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'emergency-dentistry',
    title: 'Emergency Dental Care',
    category: 'Specialty & Urgent',
    shortDescription: 'Guidance for requesting urgent dental attention when unexpected concerns arise.',
    intro:
      'Unexpected toothaches, chipped teeth, or lost restorations can be stressful. Contact a dental professional promptly to discuss urgent evaluation options.',
    involves: [
      'Guidance on requesting an urgent dental appointment',
      'Clear disclaimer that online forms are not emergency dispatch',
      'Information on when to contact local emergency medical services',
    ],
    whoMayBenefit: [
      'Patients with sudden tooth sensitivity, chips, or loose crowns',
      'Anyone needing guidance on next steps for urgent dental discomfort',
    ],
    whatToExpect: [
      'Prompt review instructions once clinic emergency contact info is configured',
      'Calm direction toward appropriate urgent care services',
    ],
    faqs: [
      {
        id: 'em-1',
        question: 'Can the AI assistant diagnose a dental emergency?',
        answer: 'No. Neither the website nor the AI assistant can assess or diagnose emergencies. For severe swelling, breathing difficulty, or trauma, contact local emergency services immediately.',
      },
    ],
    image: CLINIC_IMAGES.receptionInterior,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'pediatric-dentistry',
    title: 'Pediatric Dentistry',
    category: 'Preventive & General',
    shortDescription: 'Gentle, reassuring dental visits designed to help children feel comfortable.',
    intro:
      'Early dental experiences shape lifelong habits. Visits focus on patience, friendly explanations, and partnering closely with parents.',
    involves: [
      'Calm, age-appropriate introductions to the dental suite',
      'Guidance for parents on brushing, diet, and emerging teeth',
      'Positive, unhurried pace tailored to each child',
    ],
    whoMayBenefit: [
      'Families looking for a welcoming, reassuring dental home',
      'Parents seeking general guidance on children’s oral hygiene',
    ],
    whatToExpect: [
      'Warm greetings with time for children to explore comfortably',
      'Practical tips parents can easily follow at home',
    ],
    faqs: [
      {
        id: 'pd-1',
        question: 'How can I prepare my child for a first dental visit?',
        answer: 'Keep explanations light and positive, bring a comforting item if helpful, and arrive a few minutes early to settle in.',
      },
    ],
    image: CLINIC_IMAGES.dentalFamilyCare,
    hasDetailPage: true,
    isPlaceholder: true,
  },
  {
    slug: 'dentures',
    title: 'Dentures',
    category: 'Restorative',
    shortDescription: 'Removable full and partial restoration consultations focused on comfort and fit.',
    intro:
      'Editable placeholder card for practices offering full or partial dentures. Confirm availability and fitting details in clinic settings before publishing.',
    involves: ['Consultation and fit assessment', 'Care and cleaning guidance'],
    whoMayBenefit: ['Patients exploring removable tooth replacement options'],
    whatToExpect: ['Clear overview of consultation steps and care expectations'],
    faqs: [],
    image: CLINIC_IMAGES.consultationRoom,
    hasDetailPage: false,
    isPlaceholder: true,
  },
  {
    slug: 'gum-treatment',
    title: 'Gum Treatment',
    category: 'Preventive & General',
    shortDescription: 'Periodontal wellness evaluations supporting long-term gum and bone comfort.',
    intro:
      'Editable placeholder card for practices offering gum health therapy. Replace with verified clinic offerings when ready.',
    involves: ['Gum health assessment', 'Maintenance care discussion'],
    whoMayBenefit: ['Patients noticing bleeding or tenderness while brushing'],
    whatToExpect: ['Calm assessment and practical daily hygiene recommendations'],
    faqs: [],
    image: CLINIC_IMAGES.dentalConsultationCare,
    hasDetailPage: false,
    isPlaceholder: true,
  },
];

export interface DentistPlaceholder {
  id: string;
  displayName: string;
  qualification: string;
  specialty: string;
  shortBio: string;
  fullBio: string;
  focusAreasPlaceholder: string[];
  languagesPlaceholder: string;
  registrationPlaceholder: string;
  image?: { src: string; alt: string };
  isPlaceholder: true;
}

/**
 * Editable dentist directory placeholders.
 * Never invent names, degrees, licenses, or registrations.
 */
export const CLINIC_DENTISTS: DentistPlaceholder[] = [
  {
    id: 'principal-dentist',
    displayName: 'Principal Dentist Profile',
    qualification: 'Placeholder · Add Verified Qualification',
    specialty: 'Update with verified specialty',
    shortBio:
      'Editable practitioner slot reserved for your principal dentist’s verified background, care approach, and patient communication focus.',
    fullBio:
      'Replace this placeholder text with your principal dentist’s verified biography, clinical interests, and what patients appreciate most about their calm consultation style.',
    focusAreasPlaceholder: [
      'Add verified focus area 1',
      'Add verified focus area 2',
      'Add verified focus area 3',
    ],
    languagesPlaceholder: 'Add verified spoken languages',
    registrationPlaceholder: 'Add verified licensing / registration number if required',
    image: CLINIC_IMAGES.doctorPortraitOne,
    isPlaceholder: true,
  },
  {
    id: 'associate-dentist',
    displayName: 'Associate Dentist Profile',
    qualification: 'Placeholder · Add Verified Qualification',
    specialty: 'Update with verified specialty',
    shortBio:
      'Editable profile slot ready for a restorative, cosmetic, or family dental clinician on your team.',
    fullBio:
      'Use this profile page to share verified education, professional memberships, and treatment philosophy once confirmed by the practitioner.',
    focusAreasPlaceholder: [
      'Add verified focus area 1',
      'Add verified focus area 2',
    ],
    languagesPlaceholder: 'Add verified spoken languages',
    registrationPlaceholder: 'Add verified licensing / registration number if required',
    image: CLINIC_IMAGES.doctorPortraitTwo,
    isPlaceholder: true,
  },
  {
    id: 'dental-hygienist',
    displayName: 'Dental Team Member Profile',
    qualification: 'Placeholder · Add Verified Qualification',
    specialty: 'Preventive Care · Editable Slot',
    shortBio:
      'Reserve this directory slot for a dental hygienist, pediatric specialist, or patient care coordinator as your practice grows.',
    fullBio:
      'Replace this placeholder with verified details about how this clinician supports patient comfort, hygiene visits, and ongoing preventive care.',
    focusAreasPlaceholder: [
      'Add verified focus area 1',
      'Add verified focus area 2',
    ],
    languagesPlaceholder: 'Add verified spoken languages',
    registrationPlaceholder: 'Add verified registration details if required',
    isPlaceholder: true,
  },
];

export interface TestimonialPlaceholder {
  id: string;
  quote: string;
  attribution: string;
  context: string;
}

export const CLINIC_TESTIMONIALS: TestimonialPlaceholder[] = [
  {
    id: 'sample-1',
    quote:
      'Replace this demonstration placeholder with a genuine, consented patient reflection about feeling calm and listened to during their first dental visit.',
    attribution: 'Sample Placeholder — Not a Real Review',
    context: 'Demonstration Content · First Visit',
  },
  {
    id: 'sample-2',
    quote:
      'Replace this demonstration placeholder with verified patient feedback describing clear treatment explanations and straightforward online scheduling.',
    attribution: 'Sample Placeholder — Not a Real Review',
    context: 'Demonstration Content · Online Booking',
  },
  {
    id: 'sample-3',
    quote:
      'Replace this demonstration placeholder with an authentic patient story highlighting the warm, reassuring clinic atmosphere for the whole family.',
    attribution: 'Sample Placeholder — Not a Real Review',
    context: 'Demonstration Content · Family Care',
  },
];

export const DENTAL_FAQS = [
  {
    id: 'dfaq-1',
    question: 'How do I book my first appointment?',
    answer:
      'Visit our Appointment Booking page to choose a service, select your preferred date and time, check live availability, and submit your request. Our team sends clear confirmation details once your slot is scheduled.',
  },
  {
    id: 'dfaq-2',
    question: 'What should I bring to my first visit?',
    answer:
      'Consider bringing photo identification (if requested), any dental insurance details (if accepted by your clinic), relevant previous dental records, and a list of current medications.',
  },
  {
    id: 'dfaq-3',
    question: 'Do you accept dental insurance?',
    answer:
      'Insurance participation varies by practice and plan. Please confirm accepted plans and payment options directly with the clinic team prior to your appointment.',
  },
  {
    id: 'dfaq-4',
    question: 'How often should I schedule dental checkups?',
    answer:
      'General guidelines often suggest routine checkups every six months, though individual recommendations vary. Your dentist will advise the best schedule for your oral health.',
  },
  {
    id: 'dfaq-5',
    question: 'What should I do if I have a dental emergency?',
    answer:
      'Contact a dental professional promptly for urgent tooth pain, chips, or lost restorations. For severe facial swelling, uncontrolled bleeding, or life-threatening emergencies, contact local emergency services immediately.',
  },
  {
    id: 'dfaq-6',
    question: 'Do you offer cosmetic dental treatments?',
    answer:
      'Cosmetic services depend on your clinic’s active configuration. You can browse our service templates or book an initial consultation to discuss available options with a clinician.',
  },
];

export const NEW_PATIENT_FORMS = [
  {
    id: 'registration',
    title: 'New Patient Registration',
    description: 'Basic contact details, preferred appointment location, and communication preferences.',
  },
  {
    id: 'medical-history',
    title: 'Medical & Dental History',
    description: 'General health overview, allergies, current medications, and prior dental concerns.',
  },
  {
    id: 'insurance',
    title: 'Dental Insurance Information',
    description: 'Optional plan carrier, member ID, and subscriber details when insurance is accepted.',
  },
  {
    id: 'consent-privacy',
    title: 'Consent & Privacy Information',
    description: 'General acknowledgement of clinic booking, cancellation, and privacy notices.',
  },
  {
    id: 'patient-contact',
    title: 'Patient Contact Information',
    description: 'Emergency contact details and preferred follow-up method for clinic updates.',
  },
] as const;

export const PATIENT_RESOURCE_TOPICS = [
  {
    id: 'oral-hygiene',
    category: 'Daily Habits',
    title: 'Brushing & Flossing Basics',
    description:
      'General reminders on brushing twice daily with a soft-bristled brush, cleaning between teeth once a day, and replacing brushes regularly.',
    image: CLINIC_IMAGES.dentalHygieneDetail,
  },
  {
    id: 'preventive-care',
    category: 'Prevention',
    title: 'Preventive Dental Care',
    description:
      'How routine checkups, professional cleanings, and early conversations help monitor enamel and gum health over time.',
    image: CLINIC_IMAGES.dentalConsultationCare,
  },
  {
    id: 'children-care',
    category: 'Family',
    title: 'Children’s Dental Care Information',
    description:
      'Simple tips for helping younger patients feel comfortable, building steady brushing routines, and preparing for first dental visits.',
    image: CLINIC_IMAGES.dentalFamilyCare,
  },
  {
    id: 'treatment-prep',
    category: 'Visit Preparation',
    title: 'Preparing for Treatment',
    description:
      'What to review before your visit, including questions for your dentist, comfort preferences, and updating medication lists.',
    image: CLINIC_IMAGES.consultationRoom,
  },
  {
    id: 'post-treatment',
    category: 'Aftercare',
    title: 'Post-Treatment Care Information',
    description:
      'General post-visit reminders such as following written clinician instructions, resting as needed, and contacting the clinic with questions.',
    image: CLINIC_IMAGES.dentalTreatmentSuite,
  },
  {
    id: 'insurance-payment',
    category: 'Planning',
    title: 'Insurance & Payment Information',
    description:
      'Overview placeholder for accepted payment methods, fee estimates, and confirming insurance details before scheduling procedures.',
    image: CLINIC_IMAGES.receptionInterior,
  },
] as const;

export function getClinicDisplayName(businessName: string): string {
  const trimmed = (businessName || '').trim();
  if (!trimmed || trimmed === 'Meridian Advisory Services') {
    return CLINIC_BRAND.displayName;
  }
  return trimmed;
}

export function getClinicIntroCopy(description: string): string {
  const trimmed = (description || '').trim();
  if (
    !trimmed ||
    trimmed.includes('service organization helping individuals and businesses')
  ) {
    return CLINIC_BRAND.heroDescription;
  }
  return trimmed;
}
