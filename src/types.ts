export type QuestionStatus = 'correct' | 'partial' | 'incorrect';

export type SubmissionStatus = 'pending_review' | 'verified' | 'needs_revision';

export type NotificationStatus = 'pending' | 'sent' | 'not_configured' | 'failed';

export type UserRole = 'student' | 'teacher';

export interface GradedQuestion {
  number: number;
  questionText: string;
  studentAnswer: string;
  correctAnswer: string;
  status: QuestionStatus;
  earnedPoints: number;
  maxPoints: number;
  explanation: string;
}

export interface NotificationAttempt {
  status: NotificationStatus;
  channel: 'cloud_api' | 'wa_link';
  teacherPhone: string;
  messageId: string;
  messagePreview: string;
  fallbackUrl: string;
  detail: string;
  error?: string;
  attemptedAt: string;
}

export interface HomeworkSubmission {
  id: string;
  studentUid: string;
  studentName: string;
  teacherPhone: string;
  teacherUid: string;
  subject: string;
  homeworkTitle: string;
  score: number;
  maxScore: number;
  percentage: number;
  gradeLabel: string;
  overallFeedback: string;
  teacherNote: string;
  status: SubmissionStatus;
  questions: GradedQuestion[];
  hasImage: boolean;
  notificationStatus: NotificationStatus;
  notificationMessageId: string;
  notificationDetail?: string;
  notificationPreview?: string;
  imagePreviewUrl?: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  teacherPhone: string;
  subject: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherDirectoryEntry {
  teacherId: string;
  ownerUid: string;
  displayName: string;
  subject: string;
}

export interface GradeApiResponse {
  isReadableHomework: boolean;
  subjectDetected: string;
  overallFeedback: string;
  questions: GradedQuestion[];
  error?: string;
}

export const SUBJECT_OPTIONS = [
  'رياضيات',
  'فيزياء',
  'كيمياء',
  'علوم',
  'لغة عربية',
  'لغة إنجليزية',
  'دراسات اجتماعية',
  'مادة أخرى',
] as const;

export const MAX_BLUEPRINT_LIMITS = {
  studentNameMin: 2,
  studentNameMax: 100,
  subjectMax: 60,
  homeworkTitleMax: 120,
  overallFeedbackMax: 1500,
  teacherNoteMax: 1000,
  questionsMax: 25,
  gradeLabelMax: 40,
  messageIdMax: 160,
} as const;
