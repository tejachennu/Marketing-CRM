// Everything the website says lives here, so a change of phone number, a new success story
// or a new country is one edit. Words are from skylarkimmigration.in.

export const SITE = {
  name: 'Skylark Immigration Solutions',
  shortName: 'Skylark',
  tagline: 'We give wings to your dreams',
  url: 'https://www.skylarkimmigration.in',
  iso: 'An ISO 9001:2015 Certified Company',
  phones: [
    { label: '+91 62843 11610', short: '62843-11610', href: 'tel:+916284311610' },
    { label: '+91 81467 86773', short: '81467-86773', href: 'tel:+918146786773' },
  ],
  email: 'skylarkimmigrationsolution786@gmail.com',
  address: {
    line: 'First Floor, CC Block, Near Bus Stand, Adda Market, Nangal-140124',
    street: 'First Floor, CC Block, Near Bus Stand, Adda Market',
    city: 'Nangal',
    region: 'Punjab',
    postalCode: '140124',
    country: 'IN',
  },
  mapUrl: 'https://maps.app.goo.gl/VoF7gnp1qvX8rZSk7',
  social: {
    facebook: 'https://www.facebook.com/profile.php?id=61551708136309',
    instagram: 'https://www.instagram.com/SKylarkimmigrationsolutions786',
    youtube: 'https://www.youtube.com/@surjitsingh9830',
  },
  ceo: { name: 'Surjit Singh Thakur', role: 'CEO & Managing Director' },
} as const

export const NAV = [
  { label: 'Services', href: '#services' },
  { label: 'Coaching', href: '#coaching' },
  { label: 'Countries', href: '#countries' },
  { label: 'Success Stories', href: '#stories' },
  { label: 'About Us', href: '#about' },
  { label: 'Contact Us', href: '#contact' },
] as const

export const STATS = [
  { value: '1000+', label: 'Approved Visas' },
  { value: '5000+', label: 'Past Students' },
  { value: '20+', label: 'Years of Experience' },
] as const

export type FlagCode = 'ca' | 'gb' | 'us' | 'de' | 'au' | 'ae' | 'fr' | 'it' | 'es' | 'se'

export const HERO_FLAGS: { code: FlagCode; name: string }[] = [
  { code: 'ca', name: 'Canada' },
  { code: 'gb', name: 'UK' },
  { code: 'us', name: 'USA' },
  { code: 'de', name: 'Germany' },
  { code: 'au', name: 'Australia' },
  { code: 'ae', name: 'UAE' },
]

export type ServiceIcon = 'ielts' | 'pte' | 'study' | 'work' | 'tourist' | 'pr'

export const SERVICES: {
  icon: ServiceIcon
  title: string
  lead: string
  text: string
  cta: string
  enquiry: string
}[] = [
  {
    icon: 'ielts',
    title: 'IELTS Preparation',
    lead: 'Achieve Your Best Score with Skylark:',
    text: 'Our expert instructors provide comprehensive IELTS preparation, ensuring you master each test component with confidence. Join Skylark for tailored coaching and strategies to excel in your IELTS exam.',
    cta: 'IELTS Enquiry',
    enquiry: 'ielts',
  },
  {
    icon: 'pte',
    title: 'PTE Preparation',
    lead: 'Excel in PTE with Skylark:',
    text: 'Our PTE preparation courses are designed to help you achieve your highest potential. With personalized training and extensive practice materials, Skylark ensures you are well-prepared for success.',
    cta: 'PTE Enquiry',
    enquiry: 'pte',
  },
  {
    icon: 'study',
    title: 'Study Visa',
    lead: 'Pursue Your Academic Dreams with Skylark:',
    text: 'Unlock educational opportunities worldwide with our expert study visa services. Skylark guides you through the entire process, from application to acceptance, ensuring a smooth journey to your chosen institution.',
    cta: 'Visa Enquiry',
    enquiry: 'study',
  },
  {
    icon: 'work',
    title: 'Work Visa',
    lead: 'Advance Your Career with Skylark:',
    text: 'Explore international career prospects with our comprehensive work visa solutions. Skylark assists you in navigating the complex visa application process, making your transition to a global workforce seamless.',
    cta: 'Visa Enquiry',
    enquiry: 'work',
  },
  {
    icon: 'tourist',
    title: 'Tourist Visa & Customised Packages',
    lead: 'Discover the World with Skylark:',
    text: "Whether it's a vacation or visiting loved ones, our tourist visa services and customized travel packages make your trips hassle-free. Experience new destinations with confidence and ease, thanks to Skylark's expert assistance.",
    cta: 'Visa Enquiry',
    enquiry: 'tourist',
  },
  {
    icon: 'pr',
    title: 'Permanent Residency (PR) or LMIA',
    lead: 'Build Your Future with Skylark:',
    text: 'Achieve permanent residency or secure a Labour Market Impact Assessment (LMIA) with our dedicated support. Skylark Immigration Solutions provides expert guidance through every step, ensuring your successful settlement in your desired country.',
    cta: 'Visa Enquiry',
    enquiry: 'pr',
  },
]

export const TESTS = ['IELTS', 'PTE', 'TOEFL', 'Duolingo'] as const

export const COUNTRIES: { name: string; flags: FlagCode[]; enquiry: string }[] = [
  { name: 'Canada', flags: ['ca'], enquiry: 'canada' },
  { name: 'UAE', flags: ['ae'], enquiry: 'uae' },
  { name: 'Australia', flags: ['au'], enquiry: 'australia' },
  { name: 'Germany', flags: ['de'], enquiry: 'germany' },
  { name: 'United Kingdom', flags: ['gb'], enquiry: 'uk' },
  { name: 'USA', flags: ['us'], enquiry: 'usa' },
  { name: 'European Countries', flags: ['fr', 'it', 'es', 'se'], enquiry: 'europe' },
]

export const VISA_TYPES = ['Study Visa', 'Spouse Visa', 'Tourist Visa', 'Work Visa'] as const

export const REASONS = [
  {
    title: 'Trusted and Genuine Services',
    text: 'We have built our reputation as a trusted immigration consultancy by providing honest and reliable services. Our team is dedicated to guiding you through every step of the visa application process.',
  },
  {
    title: '20+ Years of Experience',
    text: 'With over two decades of expertise, our company has successfully helped thousands of clients navigate the complexities of immigration.',
  },
  {
    title: 'Industry Leaders',
    text: 'Recognized as industry leaders, we stay updated with the latest immigration laws and policies to offer you the best advice and support.',
  },
  {
    title: 'Legit and Reliable',
    text: 'Our services are 100% legitimate, ensuring that your application is handled professionally and ethically.',
  },
  {
    title: 'Best for Nangal and Una',
    text: 'Residents of Nangal and Una trust us for our personalized approach and local expertise. We understand the unique needs of our clients from these areas and provide tailored solutions.',
  },
] as const

// The name and result are drawn on each picture too; here they are for screen readers and Google.
export const STORIES = [
  { src: '/images/stories/nancy-rana.jpg', name: 'Nancy Rana', result: 'UK Spouse Visa' },
  { src: '/images/stories/abhishek-puri.jpg', name: 'Abhishek Puri', result: '6.5 Bands in IELTS' },
  { src: '/images/stories/vishakha-rana.jpg', name: 'Vishakha Rana', result: 'Australia Study Visa' },
  { src: '/images/stories/dhiraj-dogra.jpg', name: 'Dhiraj Dogra', result: '6.5 Bands in IELTS' },
  { src: '/images/stories/dhruv.jpg', name: 'Dhruv', result: '6.5 Bands in PTE' },
  { src: '/images/stories/sumit-rana.jpg', name: 'Sumit Rana', result: 'UK Student Visa' },
  { src: '/images/stories/lakshay-malhotra.jpg', name: 'Lakshay Malhotra', result: 'Canada Visitor Visa' },
  { src: '/images/stories/nitin-kumar.jpg', name: 'Nitin Kumar', result: 'Canada Study Visa' },
  { src: '/images/stories/nidhi.jpg', name: 'Nidhi', result: '7.5 Bands in IELTS' },
] as const

export const ABOUT = [
  'Think Visa, Think Skylark! Welcome to Skylark Immigration Solutions, your ultimate destination for seamless visa solutions and unparalleled guidance. With Skylark, unlock a world of opportunities and turn your dreams into reality.',
  'As the steward of Skylark Immigration Solutions, a 20-year-old immigration brand, I am deeply grateful to have been entrusted with the opportunity to positively impact lives and fulfill the dreams of students and youth. This journey has been nothing short of incredible, and it is one that I am committed to continuing with unwavering dedication.',
  'At Skylark, we strive to enhance the experience of our clients at every step. We believe in providing seamless visa solutions and unparalleled guidance to individuals aiming to study, work, travel, or settle abroad. Our journey is not just about facilitating immigration processes; it’s about transforming aspirations into realities.',
  'Skylark is a renowned brand in the state of Punjab, known for its commitment to excellence and customer satisfaction. As we move forward, our mission remains unchanged - to be the one-stop solution for all your immigration needs, and to continue making dreams come true.',
] as const

// Each link scrolls to the form and fills in what the person asked about (see lib/enquiry.ts).
export const FOOTER_COLUMNS: { title: string; links: { label: string; enquiry: string }[] }[] = [
  { title: 'Coaching Services', links: TESTS.map((t) => ({ label: t, enquiry: t.toLowerCase() })) },
  { title: 'Countries', links: COUNTRIES.map((c) => ({ label: c.name, enquiry: c.enquiry })) },
  {
    title: 'Immigration Type',
    links: [
      { label: 'Study', enquiry: 'study' },
      { label: 'Spouse', enquiry: 'spouse' },
      { label: 'Tourist', enquiry: 'tourist' },
      { label: 'Work', enquiry: 'work' },
    ],
  },
]
