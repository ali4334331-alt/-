import type {
  GradedQuestion,
  HomeworkSubmission,
  NotificationStatus,
  SubmissionStatus,
} from '../types';

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(input: string): string {
  return input
    .split('')
    .map((ch) => {
      const idx = ARABIC_INDIC_DIGITS.indexOf(ch);
      return idx >= 0 ? String(idx) : ch;
    })
    .join('');
}

export function normalizePhoneNumber(input: string): string {
  let digits = normalizeDigits(input).replace(/[^\d]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    return `20${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `20${digits}`;
  }
  return digits;
}

export function isValidPhoneNumber(input: string): boolean {
  const normalized = normalizePhoneNumber(input);
  return /^[0-9]{10,15}$/.test(normalized);
}

export function formatPhoneDisplay(normalized: string): string {
  if (!normalized) return '—';
  if (normalized.startsWith('20') && normalized.length === 12) {
    return `0${normalized.slice(2, 5)} ${normalized.slice(5, 8)} ${normalized.slice(8)}`;
  }
  return `+${normalized}`;
}

export interface SubmissionValidationErrors {
  studentName?: string;
  teacherPhone?: string;
  homeworkTitle?: string;
  image?: string;
}

export function validateSubmissionInput(input: {
  studentName: string;
  teacherPhone: string;
  homeworkTitle?: string;
  hasImage: boolean;
}): SubmissionValidationErrors {
  const errors: SubmissionValidationErrors = {};
  const name = input.studentName.trim();
  if (name.length < 2) {
    errors.studentName = 'يرجى كتابة اسم الطالب كاملاً (حرفين على الأقل).';
  } else if (name.length > 100) {
    errors.studentName = 'اسم الطالب يجب ألا يتجاوز 100 حرف.';
  }

  if (!input.teacherPhone.trim()) {
    errors.teacherPhone = 'يرجى إدخال رقم واتساب المستر لإرسال الإجابات إليه.';
  } else if (!isValidPhoneNumber(input.teacherPhone)) {
    errors.teacherPhone = 'رقم المستر غير صحيح. اكتب رقم موبايل صالح (مثل 01012345678).';
  }

  if (input.homeworkTitle && input.homeworkTitle.trim().length > 120) {
    errors.homeworkTitle = 'عنوان الواجب يجب ألا يتجاوز 120 حرفاً.';
  }

  if (!input.hasImage) {
    errors.image = 'يرجى تصوير الواجب أو رفع صورة واضحة قبل التصحيح.';
  }

  return errors;
}

export function getGradeLabel(percentage: number): string {
  if (percentage >= 90) return 'ممتاز';
  if (percentage >= 80) return 'جيد جداً';
  if (percentage >= 65) return 'جيد';
  if (percentage >= 50) return 'مقبول';
  return 'يحتاج تحسين';
}

export function computeGradeSummary(questions: GradedQuestion[]): {
  score: number;
  maxScore: number;
  percentage: number;
  gradeLabel: string;
  correctCount: number;
  partialCount: number;
  incorrectCount: number;
} {
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let partialCount = 0;
  let incorrectCount = 0;

  for (const q of questions) {
    const safeMax = Number.isFinite(q.maxPoints) && q.maxPoints > 0 ? q.maxPoints : 1;
    const safeEarned = Number.isFinite(q.earnedPoints)
      ? Math.max(0, Math.min(safeMax, q.earnedPoints))
      : 0;
    maxScore += safeMax;
    score += safeEarned;

    if (q.status === 'correct') correctCount += 1;
    else if (q.status === 'partial') partialCount += 1;
    else incorrectCount += 1;
  }

  const roundedScore = Math.round(score * 10) / 10;
  const roundedMax = Math.round(Math.max(1, maxScore) * 10) / 10;
  const percentage = Math.round((roundedScore / roundedMax) * 100);

  return {
    score: roundedScore,
    maxScore: roundedMax,
    percentage: Math.max(0, Math.min(100, percentage)),
    gradeLabel: getGradeLabel(percentage),
    correctCount,
    partialCount,
    incorrectCount,
  };
}

export function buildWhatsAppMessage(submission: Pick<
  HomeworkSubmission,
  'studentName' | 'subject' | 'homeworkTitle' | 'score' | 'maxScore' | 'percentage' | 'gradeLabel' | 'overallFeedback' | 'questions' | 'status' | 'teacherNote'
>): string {
  const correctCount = submission.questions.filter((q) => q.status === 'correct').length;
  const header = submission.status === 'verified'
    ? 'تقرير واجب معتمد من المستر — منصة تعلم'
    : 'إشعار واجب جديد — منصة تعلم';

  const lines = [
    header,
    `الطالب: ${submission.studentName}`,
    submission.subject ? `المادة: ${submission.subject}` : '',
    submission.homeworkTitle ? `الواجب: ${submission.homeworkTitle}` : '',
    `الدرجة: ${submission.score} / ${submission.maxScore} (${submission.percentage}% — ${submission.gradeLabel})`,
    submission.questions.length > 0
      ? `الأسئلة الصحيحة: ${correctCount} من ${submission.questions.length}`
      : '',
    submission.overallFeedback ? `ملخص التصحيح: ${submission.overallFeedback}` : '',
    submission.teacherNote ? `ملاحظة المستر: ${submission.teacherNote}` : '',
    submission.status === 'pending_review'
      ? 'يرجى مراجعة الواجب وتأكيد الدرجة عبر بوابة المستر في المنصة.'
      : '',
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildWhatsAppUrl(
  teacherPhone: string,
  submission: Pick<
    HomeworkSubmission,
    'studentName' | 'subject' | 'homeworkTitle' | 'score' | 'maxScore' | 'percentage' | 'gradeLabel' | 'overallFeedback' | 'questions' | 'status' | 'teacherNote'
  >
): string {
  const digits = normalizePhoneNumber(teacherPhone);
  const message = buildWhatsAppMessage(submission);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function filterSubmissions(
  submissions: HomeworkSubmission[],
  filters: {
    status?: SubmissionStatus | 'all';
    search?: string;
    teacherPhone?: string;
  }
): HomeworkSubmission[] {
  const normalizedFilterPhone = filters.teacherPhone?.trim()
    ? normalizePhoneNumber(filters.teacherPhone)
    : '';
  const queryText = (filters.search ?? '').trim().toLowerCase();

  return submissions.filter((sub) => {
    if (filters.status && filters.status !== 'all' && sub.status !== filters.status) {
      return false;
    }
    if (normalizedFilterPhone && sub.teacherPhone !== normalizedFilterPhone) {
      return false;
    }
    if (queryText) {
      const haystack = `${sub.studentName} ${sub.homeworkTitle} ${sub.subject} ${sub.teacherPhone}`.toLowerCase();
      if (!haystack.includes(queryText)) {
        return false;
      }
    }
    return true;
  });
}

export function computeInboxStats(submissions: HomeworkSubmission[]): {
  total: number;
  pending: number;
  verified: number;
  needsRevision: number;
  averagePercentage: number;
  notificationsSent: number;
} {
  let pending = 0;
  let verified = 0;
  let needsRevision = 0;
  let percentageSum = 0;
  let notificationsSent = 0;

  for (const sub of submissions) {
    if (sub.status === 'pending_review') pending += 1;
    else if (sub.status === 'verified') verified += 1;
    else if (sub.status === 'needs_revision') needsRevision += 1;

    if (sub.notificationStatus === 'sent') notificationsSent += 1;
    percentageSum += Number.isFinite(sub.percentage) ? sub.percentage : 0;
  }

  return {
    total: submissions.length,
    pending,
    verified,
    needsRevision,
    averagePercentage: submissions.length > 0 ? Math.round(percentageSum / submissions.length) : 0,
    notificationsSent,
  };
}

export function canTransitionStatus(
  current: SubmissionStatus,
  next: SubmissionStatus
): boolean {
  if (current === 'verified') return false;
  return next === 'verified' || next === 'needs_revision';
}

export function getStatusLabel(status: SubmissionStatus): string {
  switch (status) {
    case 'verified':
      return 'تم التأكيد';
    case 'needs_revision':
      return 'يحتاج مراجعة';
    default:
      return 'بانتظار التأكيد';
  }
}

export function getNotificationLabel(status: NotificationStatus): string {
  switch (status) {
    case 'sent':
      return 'تم إرسال واتساب تلقائياً';
    case 'not_configured':
      return 'جاهز للإرسال عبر واتساب';
    case 'failed':
      return 'تعذّر الإرسال التلقائي';
    default:
      return 'جاري الإرسال';
  }
}

export function formatArabicDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}

export function generateSubmissionId(): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `hw_${Date.now()}_${randomPart}`;
}
