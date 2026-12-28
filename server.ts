import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_IMAGE_BASE64_LENGTH = 42 * 1024 * 1024; // ~30MB raw binary

const GRADING_SCHEMA = {
  type: 'object',
  properties: {
    subjectDetected: {
      type: 'string',
      description: 'المادة الدراسية المكتشفة من الورقة بالعربية (مثل: رياضيات، علوم، لغة عربية).',
    },
    overallFeedback: {
      type: 'string',
      description: 'ملخص تشجيعي ودقيق لأداء الطالب بالعربية في جملتين أو ثلاث جمل.',
    },
    isReadableHomework: {
      type: 'boolean',
      description: 'هل الصورة واضحة وتحتوي على واجب مدرسي قابل للتصحيح؟',
    },
    questions: {
      type: 'array',
      description: 'قائمة الأسئلة الموجودة في صورة الواجب وتصحيح كل سؤال بالتفصيل.',
      items: {
        type: 'object',
        properties: {
          number: {
            type: 'integer',
            description: 'رقم السؤال بالترتيب.',
          },
          questionText: {
            type: 'string',
            description: 'نص السؤال أو المعادلة كما يظهر في الورقة.',
          },
          studentAnswer: {
            type: 'string',
            description: 'إجابة الطالب المكتوبة في الورقة.',
          },
          correctAnswer: {
            type: 'string',
            description: 'الإجابة الصحيحة النموذجية.',
          },
          status: {
            type: 'string',
            enum: ['correct', 'partial', 'incorrect'],
            description: 'حالة إجابة الطالب.',
          },
          earnedPoints: {
            type: 'number',
            description: 'الدرجة المستحقة لهذا السؤال.',
          },
          maxPoints: {
            type: 'number',
            description: 'الدرجة النهائية لهذا السؤال.',
          },
          explanation: {
            type: 'string',
            description: 'شرح مختصر وواضح بالعربية لسبب التصحيح أو الخطأ وكيفية الحل الصحيح.',
          },
        },
        required: [
          'number',
          'questionText',
          'studentAnswer',
          'correctAnswer',
          'status',
          'earnedPoints',
          'maxPoints',
          'explanation',
        ],
      },
    },
  },
  required: ['subjectDetected', 'overallFeedback', 'isReadableHomework', 'questions'],
};

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function sanitizeMimeType(rawMime: unknown): string {
  const mime = typeof rawMime === 'string' ? rawMime.toLowerCase().trim() : '';
  if (mime === 'image/jpg') return 'image/jpeg';
  return ALLOWED_MIME_TYPES.has(mime) ? mime : '';
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/grade', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(500).json({
          error: 'مفتاح خدمة التصحيح غير متاح حالياً. تأكد من إعداده في Settings > Secrets.',
        });
        return;
      }

      const body = req.body ?? {};
      const studentName = sanitizeText(body.studentName, 100);
      const subject = sanitizeText(body.subject, 60);
      const homeworkTitle = sanitizeText(body.homeworkTitle, 120);
      const mimeType = sanitizeMimeType(body.mimeType);
      const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';

      if (!studentName || studentName.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال اسم الطالب بشكل صحيح.' });
        return;
      }

      if (!mimeType || !rawBase64) {
        res.status(400).json({ error: 'يرجى رفع صورة واضحة للواجب بصيغة JPG أو PNG أو WebP.' });
        return;
      }

      if (rawBase64.length > MAX_IMAGE_BASE64_LENGTH) {
        res.status(400).json({ error: 'حجم الصورة كبير جداً. يرجى اختيار صورة أصغر من 30 ميجابايت.' });
        return;
      }

      const strippedBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

      const prompt = [
        `اسم الطالب: ${studentName}.`,
        subject ? `المادة المختارة: ${subject}.` : '',
        homeworkTitle ? `عنوان الواجب: ${homeworkTitle}.` : '',
        'اقرأ صورة الواجب بدقة، واستخرج كل سؤال ظاهر في الورقة مع إجابة الطالب المكتوبة، ثم صححه بدقة وعدل واذكر الإجابة النموذجية وسبب الخطأ إن وجد.',
        'إذا كانت إجابة الطالب صحيحة جزئياً (مثل نسيان الحل السالب في معادلة تربيعية مثل x^2 = 25 أو خطأ في إشارة)، قيّمها كـ partial وامنحها درجة جزئية عادلة مع التوضيح.',
        'استخدم لغة عربية واضحة ومبسطة ومشجعة للطالب، واحتفظ بالمعادلات الرياضية والرموز كما هي.',
        'أعطِ كل سؤال درجة منطقية (مثلاً من 2 أو 5 درجات) بحيث تكون الدرجات عادلة وواضحة للمستر.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'أنت مساعد مدرس محترف ودقيق متخصص في تصحيح الواجبات المدرسية من الصور. افحص خط الطالب بعناية ولا تخترع أسئلة غير موجودة في الصورة. إذا لم تكن الصورة واضحة أو لا تحتوي على واجب، اجعل isReadableHomework يساوي false وأعد قائمة questions فارغة مع نصيحة واضحة لإعادة التصوير. أعد دائماً JSON مطابق للمخطط المطلوب فقط.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: strippedBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GRADING_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'لم يصل رد من خدمة التصحيح. يرجى المحاولة مرة أخرى.',
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'تعذّر قراءة نتيجة التصحيح بشكل صحيح. يرجى إعادة المحاولة.',
        });
        return;
      }

      const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions.slice(0, 25) : [];
      const questions = rawQuestions.map((item, idx) => {
        const q = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const maxPoints = clampNumber(q.maxPoints, 1, 100, 2);
        const rawStatus = q.status === 'correct' || q.status === 'partial' || q.status === 'incorrect'
          ? q.status
          : 'incorrect';
        const defaultEarned = rawStatus === 'correct' ? maxPoints : rawStatus === 'partial' ? maxPoints / 2 : 0;
        const earnedPoints = clampNumber(q.earnedPoints, 0, maxPoints, defaultEarned);

        return {
          number: Math.max(1, Math.round(clampNumber(q.number, 1, 100, idx + 1))),
          questionText: sanitizeText(q.questionText, 300) || `سؤال ${idx + 1}`,
          studentAnswer: sanitizeText(q.studentAnswer, 300) || 'لا توجد إجابة واضحة',
          correctAnswer: sanitizeText(q.correctAnswer, 300) || '—',
          status: rawStatus,
          earnedPoints,
          maxPoints,
          explanation: sanitizeText(q.explanation, 500) || '',
        };
      });

      res.json({
        isReadableHomework: Boolean(parsed.isReadableHomework && questions.length > 0),
        subjectDetected: sanitizeText(parsed.subjectDetected, 60) || subject || 'عام',
        overallFeedback: sanitizeText(parsed.overallFeedback, 1500) || 'تم فحص الورقة بنجاح.',
        questions,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('Grading API error:', message);
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        res.status(502).json({
          error: 'تعذّر التحقق من مفتاح خدمة التصحيح. يرجى مراجعته في Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'تم الوصول للحد المؤقت للطلبات. يرجى الانتظار لحظات والمحاولة مجدداً.',
        });
        return;
      }
      res.status(502).json({
        error: 'حدث خطأ أثناء تصحيح صورة الواجب. يرجى المحاولة مرة أخرى.',
      });
    }
  });

  app.post('/api/notify-whatsapp', async (req, res) => {
    try {
      const body = req.body ?? {};
      const teacherPhoneRaw = sanitizeText(body.teacherPhone, 30);
      const studentName = sanitizeText(body.studentName, 100);
      const subject = sanitizeText(body.subject, 60);
      const homeworkTitle = sanitizeText(body.homeworkTitle, 120);
      const gradeLabel = sanitizeText(body.gradeLabel, 40);
      const overallFeedback = sanitizeText(body.overallFeedback, 600);
      const score = clampNumber(body.score, 0, 1000, 0);
      const maxScore = clampNumber(body.maxScore, 1, 1000, 1);
      const percentage = clampNumber(body.percentage, 0, 100, 0);
      const questionCount = Math.max(0, Math.round(clampNumber(body.questionCount, 0, 100, 0)));
      const correctCount = Math.max(0, Math.round(clampNumber(body.correctCount, 0, 100, 0)));

      // Normalize Arabic-Indic digits and Egyptian/international phone format
      const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
      let digits = teacherPhoneRaw
        .split('')
        .map((ch) => {
          const idx = arabicDigits.indexOf(ch);
          return idx >= 0 ? String(idx) : ch;
        })
        .join('')
        .replace(/[^\d]/g, '');

      if (digits.startsWith('00')) digits = digits.slice(2);
      if (digits.length === 11 && digits.startsWith('01')) {
        digits = `20${digits.slice(1)}`;
      } else if (digits.length === 10 && digits.startsWith('1')) {
        digits = `20${digits}`;
      }

      if (!/^[0-9]{10,15}$/.test(digits)) {
        res.status(400).json({
          status: 'failed',
          error: 'رقم واتساب المدرس غير صالح. يرجى التأكد من الرقم وإعادة المحاولة.',
        });
        return;
      }

      if (!studentName || studentName.length < 2) {
        res.status(400).json({
          status: 'failed',
          error: 'اسم الطالب مطلوب لإرسال الإشعار.',
        });
        return;
      }

      const messageLines = [
        'إشعار واجب جديد — منصة تعلم',
        `الطالب: ${studentName}`,
        subject ? `المادة: ${subject}` : '',
        homeworkTitle ? `الواجب: ${homeworkTitle}` : '',
        `الدرجة المبدئية: ${score} / ${maxScore} (${percentage}% — ${gradeLabel || 'مقيّم'})`,
        questionCount > 0 ? `الأسئلة الصحيحة: ${correctCount} من ${questionCount}` : '',
        overallFeedback ? `ملخص التصحيح: ${overallFeedback}` : '',
        'يرجى مراجعة الواجب وتأكيد الدرجة عبر بوابة المستر في المنصة.',
      ].filter(Boolean);

      const messageText = messageLines.join('\n');
      const fallbackUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

      const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || 'v21.0';

      if (!accessToken || !phoneNumberId) {
        res.status(200).json({
          status: 'not_configured',
          channel: 'wa_link',
          teacherPhone: digits,
          messagePreview: messageText,
          fallbackUrl,
          attemptedAt: new Date().toISOString(),
          detail: 'تم تجهيز رسالة الإشعار تلقائياً لرقم واتساب المدرس. لتفعيل الإرسال الصامت عبر الخادم، أضف بيانات WhatsApp Cloud API في Settings > Secrets.',
        });
        return;
      }

      const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
      const waResponse = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: digits,
          type: 'text',
          text: {
            preview_url: false,
            body: messageText,
          },
        }),
      });

      const waData = (await waResponse.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };

      if (!waResponse.ok) {
        console.error('WhatsApp Cloud API error:', waResponse.status, waData?.error?.message);
        res.status(502).json({
          status: 'failed',
          channel: 'wa_link',
          teacherPhone: digits,
          messagePreview: messageText,
          fallbackUrl,
          attemptedAt: new Date().toISOString(),
          error: waData?.error?.message
            ? `تعذّر الإرسال عبر واتساب Cloud API: ${waData.error.message}`
            : 'تعذّر إرسال إشعار واتساب تلقائياً. يمكنك الإرسال مباشرة عبر الرابط.',
        });
        return;
      }

      res.json({
        status: 'sent',
        channel: 'cloud_api',
        teacherPhone: digits,
        messageId: waData.messages?.[0]?.id ?? '',
        messagePreview: messageText,
        fallbackUrl,
        attemptedAt: new Date().toISOString(),
        detail: 'تم إرسال إشعار واتساب تلقائياً إلى رقم المدرس بنجاح.',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error('Notify WhatsApp error:', msg);
      res.status(502).json({
        status: 'failed',
        channel: 'wa_link',
        attemptedAt: new Date().toISOString(),
        error: 'حدث خطأ أثناء إرسال إشعار واتساب التلقائي.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // HMR is disabled in this environment; serve a WebSocket-free /@vite/client shim
    // so CSS style injection and React Refresh imports work without failed WS connections.
    app.get('/@vite/client', (_req, res) => {
      res
        .status(200)
        .set({ 'Content-Type': 'application/javascript; charset=utf-8' })
        .send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const [pathPart, hashPart] = url.split('#');
  const sep = pathPart.includes('?') ? '&' : '?';
  return pathPart + sep + queryToInject + (hashPart ? '#' + hashPart : '');
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Taallam server running on http://localhost:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
