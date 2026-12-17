export type Lang = 'ar' | 'en';

export const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'ابريل',
  'مايو',
  'يونيه',
  'يوليو',
  'اغسطس',
  'سبتمبر',
  'اكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export const ENGLISH_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const dict = {
  ar: {
    appName: 'إدارة وتحليل الأعطال',
    navDashboard: 'لوحة القيادة',
    navAnalysis: 'التحليل',
    navCompare: 'مقارنة',
    navDuplicates: 'المتكررة',
    navBreakdowns: 'الأعطال',
    navMachines: 'المعدات',
    navTechnicians: 'الفنيين',
    navDaysOff: 'الإجازات',
    navActivity: 'سجل الزيارات',
    activityTitle: 'مراقبة الدخول والزيارات',
    navSettings: 'الإعدادات',
    sectionAnalysis: 'التقارير والتحليل',
    sectionData: 'إدارة البيانات',
    addBreakdown: 'تسجيل عطل',
    upToDate: 'التراكمي (UTD)',
    monthly: 'الشهري',
    trends: 'الاتجاهات',
    year: 'السنة',
    month: 'الشهر',
    exportExcel: 'تصدير Excel',
    summaryView: 'ملخص مريح',
    fullView: 'تفصيلي (16 عمود)',
    hideEmpty: 'إخفاء بدون أعطال',
    showAll: 'إظهار الكل',
    overall: 'الكل',
    plant: 'المصنع',
    department: 'القسم',
    machineType: 'نوع المعدة',
    machine: 'المعدة',
    technician: 'المسئول عن الحل',
    totalBreakdowns: 'إجمالي الأعطال',
    totalDowntime: 'إجمالي التوقف',
    repairTime: 'وقت الإصلاح',
    mttr: 'MTTR',
    mtbf: 'MTBF',
    major: 'رئيسي (Major)',
    minor: 'عادي (Minor)',
    prodEffect: 'تأثير على الإنتاج',
    prodEffectYes: 'أثّر على الإنتاج',
    noProdEffect: 'بدون تأثير',
    search: 'بحث...',
    reset: 'مسح الفلاتر',
    save: 'حفظ',
    saveAndAnother: 'حفظ وإضافة آخر',
    cancel: 'إلغاء',
    close: 'إغلاق',
    edit: 'تعديل',
    deactivate: 'إيقاف',
    reactivate: 'تفعيل',
    remove: 'إزالة من السجل',
    restore: 'استرجاع',
    active: 'نشط',
    inactive: 'موقوف',
    removed: 'مُزال',
    status: 'الحالة',
    all: 'الكل',
    yes: 'نعم',
    no: 'لا',
    actions: 'إجراءات',
    date: 'التاريخ',
    from: 'من (تاريخ ووقت)',
    to: 'إلى (تاريخ ووقت)',
    duration: 'المدة',
    description: 'توصيف العطل',
    solution: 'الحل وقطع الغيار',
    prodDuration: 'مدة التأثير على الإنتاج (دقيقة)',
    uniqueKey: 'المفتاح الموحّد',
    pendingSolution: 'بدون حل',
    repeatedOnly: 'المتكررة فقط',
    quickAdd: '+ جديد',
    noData: 'لا توجد بيانات في هذه الفترة',
    loading: 'جاري التحميل...',
    retry: 'إعادة المحاولة',
    minUnit: 'د',
    hrUnit: 'س',
    breakdownsCount: 'عطل',
    daysOffTitle: 'أيام الإجازات',
    calDays: 'أيام الشهر',
    daysOffCol: 'أيام الإجازة',
    workingDays: 'أيام التشغيل',
    workingMinutes: 'دقائق التشغيل',
    saveChanges: 'حفظ التغييرات',
    rootCauseLabel: 'السبب الجذري وخطة العمل (Root Cause & Action Plan)',
    saveNote: 'حفظ الملاحظة',
    settingsRules: 'قواعد الحساب',
    settingsLists: 'القوائم المرجعية',
    settingsImport: 'استيراد من Excel',
    thresholdLabel: 'حد التصنيف (دقيقة)',
    boundaryLabel: 'عند تساوي المدة بالحد تماماً',
    allUtilities: 'جميع المرافق (All Utilities)',
    allYears: 'كل السنوات',
    yearVsYear: 'سنة بسنة',
    perTechnician: 'حسب الفني (Per Technician)',
    perMachine: 'حسب المعدة (Per Machine)',
    hoursPerDayLabel: 'ساعات التشغيل اليومية',
  },
  en: {
    appName: 'Maintenance Analytics',
    navAnalysis: 'Analysis',
    navCompare: 'Compare',
    navDuplicates: 'Duplicates',
    navDashboard: 'Dashboard',
    navBreakdowns: 'Breakdowns',
    navMachines: 'Machines',
    navTechnicians: 'Technicians',
    navDaysOff: 'Days Off',
    navActivity: 'Activity Log',
    activityTitle: 'Login & Visit Monitor',
    navSettings: 'Settings',
    sectionAnalysis: 'Analysis',
    sectionData: 'Data Management',
    addBreakdown: 'Add Breakdown',
    upToDate: 'Up-to-Date',
    monthly: 'Monthly',
    trends: 'Trends',
    year: 'Year',
    month: 'Month',
    exportExcel: 'Export Excel',
    summaryView: 'Summary',
    fullView: 'Full (16 cols)',
    hideEmpty: 'Hide empty',
    showAll: 'Show all',
    overall: 'Overall',
    plant: 'Plant',
    department: 'Department',
    machineType: 'Machine Type',
    machine: 'Machine',
    technician: 'Technician',
    totalBreakdowns: 'Total Breakdowns',
    totalDowntime: 'Total Downtime',
    repairTime: 'Repair Time',
    mttr: 'MTTR',
    mtbf: 'MTBF',
    major: 'Major',
    minor: 'Minor',
    prodEffect: 'Production Effect',
    prodEffectYes: 'Affected Prod.',
    noProdEffect: 'No Effect',
    search: 'Search...',
    reset: 'Reset',
    save: 'Save',
    saveAndAnother: 'Save & Add Another',
    cancel: 'Cancel',
    close: 'Close',
    edit: 'Edit',
    deactivate: 'Deactivate',
    reactivate: 'Reactivate',
    remove: 'Remove',
    restore: 'Restore',
    active: 'Active',
    inactive: 'Inactive',
    removed: 'Removed',
    status: 'Status',
    all: 'All',
    yes: 'Yes',
    no: 'No',
    actions: 'Actions',
    date: 'Date',
    from: 'Start Date & Time',
    to: 'End Date & Time',
    duration: 'Duration',
    description: 'Breakdown Description',
    solution: 'Solution & Spare Parts',
    prodDuration: 'Production Effect Duration (min)',
    uniqueKey: 'Unique Key',
    pendingSolution: 'Pending Solution',
    repeatedOnly: 'Repeated Only',
    quickAdd: '+ New',
    noData: 'No data recorded for this period',
    loading: 'Loading...',
    retry: 'Retry',
    minUnit: 'min',
    hrUnit: 'h',
    breakdownsCount: 'breakdowns',
    daysOffTitle: 'Days Off',
    calDays: 'Calendar Days',
    daysOffCol: 'Days Off',
    workingDays: 'Working Days',
    workingMinutes: 'Working Minutes',
    saveChanges: 'Save Changes',
    rootCauseLabel: 'Root Cause & Action Plan',
    saveNote: 'Save Note',
    settingsRules: 'Calculation Rules',
    settingsLists: 'Reference Lists',
    settingsImport: 'Excel Import',
    thresholdLabel: 'Classification Threshold (min)',
    boundaryLabel: 'When duration equals threshold',
    allUtilities: 'For All Utilities',
    allYears: 'All Years',
    yearVsYear: 'Year vs Year',
    perTechnician: 'Per Technician',
    perMachine: 'Per Machine',
    hoursPerDayLabel: 'Operating Hours / Day',
  },
};

export type TranslationKey = keyof typeof dict.ar;

export function t(lang: Lang, key: TranslationKey): string {
  return dict[lang][key] ?? dict.en[key] ?? key;
}

export function formatNumber(n: number | null | undefined, decimals = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return '–';
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatDurationParts(minutes: number | null | undefined, lang: Lang): { primary: string; secondary: string } {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
    return { primary: '–', secondary: '' };
  }
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  const primary = `${formatNumber(m)} ${t(lang, 'minUnit')}`;
  if (h === 0) return { primary, secondary: '' };
  const secondary =
    rem > 0
      ? `${formatNumber(h)} ${t(lang, 'hrUnit')} ${rem} ${t(lang, 'minUnit')}`
      : `${formatNumber(h)} ${t(lang, 'hrUnit')}`;
  return { primary, secondary };
}

export function normalizeArabicClient(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}
