import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhoneNumber,
  isValidPhoneNumber,
  validateSubmissionInput,
  computeGradeSummary,
  buildWhatsAppUrl,
  filterSubmissions,
  computeInboxStats,
  canTransitionStatus,
} from './homeworkLogic';
import type { GradedQuestion, HomeworkSubmission } from '../types';

test('normalizePhoneNumber handles Arabic-Indic digits and Egyptian prefixes', () => {
  assert.equal(normalizePhoneNumber('01012345678'), '201012345678');
  assert.equal(normalizePhoneNumber('٠١٠ ١٢٣٤-٥٦٧٨'), '201012345678');
  assert.equal(normalizePhoneNumber('+20 101 234 5678'), '201012345678');
  assert.equal(normalizePhoneNumber('00966501234567'), '966501234567');
});

test('isValidPhoneNumber validates normalized length', () => {
  assert.equal(isValidPhoneNumber('01012345678'), true);
  assert.equal(isValidPhoneNumber('+966501234567'), true);
  assert.equal(isValidPhoneNumber('12345'), false);
  assert.equal(isValidPhoneNumber(''), false);
});

test('validateSubmissionInput catches empty student name, bad phone, and missing image', () => {
  const errors = validateSubmissionInput({
    studentName: 'أ',
    teacherPhone: '123',
    hasImage: false,
  });
  assert.ok(errors.studentName);
  assert.ok(errors.teacherPhone);
  assert.ok(errors.image);

  const ok = validateSubmissionInput({
    studentName: 'يوسف أحمد',
    teacherPhone: '01012345678',
    homeworkTitle: 'واجب الجبر',
    hasImage: true,
  });
  assert.deepEqual(ok, {});
});

test('computeGradeSummary calculates accurate score, percentage, and Arabic grade', () => {
  const questions: GradedQuestion[] = [
    {
      number: 1,
      questionText: '2x + 6 = 14',
      studentAnswer: 'x = 4',
      correctAnswer: 'x = 4',
      status: 'correct',
      earnedPoints: 2,
      maxPoints: 2,
      explanation: 'صحيح.',
    },
    {
      number: 2,
      questionText: 'x^2 = 25',
      studentAnswer: 'x = 5',
      correctAnswer: 'x = ±5',
      status: 'partial',
      earnedPoints: 1,
      maxPoints: 2,
      explanation: 'ناقص الحل السالب.',
    },
    {
      number: 3,
      questionText: '18 - 5',
      studentAnswer: '15',
      correctAnswer: '13',
      status: 'incorrect',
      earnedPoints: 0,
      maxPoints: 2,
      explanation: 'خطأ في الطرح.',
    },
  ];
  const summary = computeGradeSummary(questions);
  assert.equal(summary.score, 3);
  assert.equal(summary.maxScore, 6);
  assert.equal(summary.percentage, 50);
  assert.equal(summary.gradeLabel, 'مقبول');
  assert.equal(summary.correctCount, 1);
  assert.equal(summary.partialCount, 1);
  assert.equal(summary.incorrectCount, 1);
});

test('buildWhatsAppUrl encodes Arabic student report for teacher number', () => {
  const url = buildWhatsAppUrl('01012345678', {
    studentName: 'سلمى محمود',
    subject: 'رياضيات',
    homeworkTitle: 'الدرس الأول',
    score: 8,
    maxScore: 10,
    percentage: 80,
    gradeLabel: 'جيد جداً',
    overallFeedback: 'أداء مميز.',
    questions: [],
    status: 'pending_review',
    teacherNote: '',
  });
  assert.ok(url.startsWith('https://wa.me/201012345678?text='));
  assert.ok(decodeURIComponent(url).includes('سلمى محمود'));
  assert.ok(decodeURIComponent(url).includes('8 / 10'));
});

test('filterSubmissions, computeInboxStats, and canTransitionStatus enforce review workflow', () => {
  const base: HomeworkSubmission[] = [
    {
      id: 'sub_1',
      studentUid: 'u1',
      studentName: 'أحمد علي',
      teacherPhone: '201012345678',
      teacherUid: '',
      subject: 'رياضيات',
      homeworkTitle: 'جبر',
      score: 9,
      maxScore: 10,
      percentage: 90,
      gradeLabel: 'ممتاز',
      overallFeedback: '',
      teacherNote: '',
      status: 'pending_review',
      questions: [],
      hasImage: true,
      notificationStatus: 'sent',
      notificationMessageId: 'wamid.1',
      createdAt: '2026-12-28T10:00:00Z',
      updatedAt: '2026-12-28T10:00:00Z',
    },
    {
      id: 'sub_2',
      studentUid: 'u2',
      studentName: 'مريم حسن',
      teacherPhone: '201099998888',
      teacherUid: '',
      subject: 'علوم',
      homeworkTitle: 'الخلية',
      score: 7,
      maxScore: 10,
      percentage: 70,
      gradeLabel: 'جيد',
      overallFeedback: '',
      teacherNote: 'أحسنتِ',
      status: 'verified',
      questions: [],
      hasImage: true,
      notificationStatus: 'not_configured',
      notificationMessageId: '',
      createdAt: '2026-12-28T09:00:00Z',
      updatedAt: '2026-12-28T09:30:00Z',
    },
  ];

  const byPhone = filterSubmissions(base, { teacherPhone: '01012345678' });
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].id, 'sub_1');

  const stats = computeInboxStats(base);
  assert.equal(stats.total, 2);
  assert.equal(stats.pending, 1);
  assert.equal(stats.verified, 1);
  assert.equal(stats.notificationsSent, 1);
  assert.equal(stats.averagePercentage, 80);

  assert.equal(canTransitionStatus('pending_review', 'verified'), true);
  assert.equal(canTransitionStatus('needs_revision', 'verified'), true);
  assert.equal(canTransitionStatus('verified', 'needs_revision'), false);
});
