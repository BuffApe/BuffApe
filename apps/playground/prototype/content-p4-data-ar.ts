// Draft P4's right-to-left sample: the home page and a post in Arabic (made up), with the menus
// in the same language. The owner writes these; they are shown as written.
import type { Link } from './content-p2-data.ts';
import type { Section } from './content-p4-data.ts';
import type { FullPost, Topic } from './content-p4-data-blog.ts';

export const arLinks: readonly Link[] = [
  { id: 's1', label: 'المنتج', path: '/ar/product' },
  { id: 's2', label: 'الأسعار', path: '/ar/pricing' },
  { id: 's3', label: 'التوثيق', path: '/ar/docs' },
  { id: 's4', label: 'المدونة', path: '/ar/blog' },
];
export const arFooter: readonly Link[] = [
  { id: 'f1', label: 'الحالة', path: '/ar/status' },
  { id: 'f2', label: 'الخصوصية', path: '/ar/privacy' },
  { id: 'f3', label: 'الشروط', path: '/ar/terms' },
  { id: 'f4', label: 'اتصل بنا', path: '/ar/contact' },
];
export const arCta = 'ابدأ مجانًا';
const start = { label: arCta, path: '/ar/sign-up' };

export const arHome: readonly Section[] = [
  {
    id: 'h1',
    type: 'hero',
    v: 1,
    title: 'عمل فريقك، متزامن دائمًا',
    text: 'يحفظ Mossgate الملفات والملاحظات والقرارات في مساحة واحدة مشتركة، على كل جهاز.',
    primary: start,
    secondary: { label: 'اقرأ التوثيق', path: '/ar/docs' },
    image: { alt: 'مساحة مشتركة مفتوحة على حاسوب', scene: 'desk' },
  },
  {
    id: 'f1',
    type: 'features',
    v: 1,
    title: 'كل شيء في مكان واحد',
    items: [
      { icon: 'refresh-cw', title: 'محدّث دائمًا', text: 'تصل التغييرات إلى الجميع في ثوانٍ.' },
      { icon: 'lock', title: 'خاص افتراضيًا', text: 'لا يرى المساحة إلا من تدعوهم.' },
      { icon: 'download', title: 'ملكك دائمًا', text: 'صدّر كل شيء في أي وقت كملفات.' },
    ],
  },
  {
    id: 's1',
    type: 'steps',
    v: 1,
    title: 'جاهز خلال دقائق',
    items: [
      { title: 'أنشئ مساحة', text: 'سمّها باسم مشروع أو فريق.' },
      { title: 'ادعُ فريقك', text: 'أرسل رابطًا، فينضمون ببريدهم.' },
      { title: 'اعمل كالمعتاد', text: 'احفظ ملفاتك كما تفعل دائمًا.' },
    ],
  },
  {
    id: 'q1',
    type: 'quote',
    v: 1,
    text: 'توقفنا عن السؤال «أي نسخة هذه؟». في أسبوع التحول نفسه، اختفى السؤال.',
    name: 'سلمى حداد',
    role: 'مديرة استوديو',
  },
  {
    id: 'a1',
    type: 'faq',
    v: 1,
    title: 'أسئلة وأجوبة',
    items: [
      { q: 'هل توجد خطة مجانية؟', a: 'نعم، حتى ثلاثة أشخاص، بلا حد زمني.' },
      { q: 'هل يمكنني تصدير بياناتي؟', a: 'في أي وقت، كملفات عادية.' },
    ],
  },
  {
    id: 'b1',
    type: 'band',
    v: 1,
    title: 'جرّبه مع فريقك',
    text: 'مجاني حتى ثلاثة أشخاص. لا حاجة إلى بطاقة.',
    action: start,
    tone: 'brand',
  },
];

export const arTopics: readonly Topic[] = [
  { id: 't1', label: 'الهندسة', path: '/ar/blog/topics/engineering' },
  { id: 't2', label: 'الإصدارات', path: '/ar/blog/topics/releases' },
];

export const arPost: FullPost = {
  id: 'p1',
  title: 'كيف جعلنا المزامنة أسرع بثلاث مرات',
  summary: 'تغييرات أصغر، تُرسل أبكر، ورحلة ذهاب وإياب أقل.',
  path: '/ar/blog/faster-sync',
  author: 'سلمى حداد',
  date: '2026-12-01T09:00:00Z',
  minutes: 6,
  topics: ['الهندسة', 'الإصدارات'],
  cover: { alt: 'تلال عند الفجر', scene: 'hills' },
  look: 0,
  body: [
    {
      id: 'p1',
      type: 'paragraph',
      text: 'حتى هذا الشهر، كان Mossgate يرسل الملف كاملًا في كل مرة يتغير فيها. في المساحات الكبيرة كان ذلك يعني الانتظار.',
    },
    { id: 'p2', type: 'heading', text: 'أرسل ما تغيّر فقط' },
    {
      id: 'p3',
      type: 'paragraph',
      text: 'تُرسل المزامنة الآن الأجزاء التي تغيّرت من الملف، ولا شيء غيرها.',
    },
    { id: 'p4', type: 'quote', text: 'أسرع طلب هو الذي لا تحتاج إلى إرساله أبدًا.' },
  ],
};
export const arAuthor = { name: 'سلمى حداد', role: 'مهندسة', path: '/ar/blog/authors/salma' };
