export function HowItWorksSection() {
  const steps = [
    {
      index: '01.',
      title: 'صوّر الواجب واكتب البيانات',
      body: 'يدخل الطالب اسمه ورقم واتساب المستر، ثم يلتقط صورة واضحة لصفحة الواجب من الهاتف أو يرفعها مباشرة.',
    },
    {
      index: '02.',
      title: 'تصحيح فوري وشرح كل سؤال',
      body: 'تقرأ المنصة خط الطالب وإجاباته، وتحسب الدرجة المبدئية وتكتب توضيحاً مبسطاً لأي خطأ أو خطوة ناقصة.',
    },
    {
      index: '03.',
      title: 'إشعار واتساب وتأكيد المستر',
      body: 'تُرسل رسالة تلقائية لرقم واتساب المستر فور التصحيح ليراجع الورقة من بوابة المستر ويعتمد الدرجة النهائية.',
    },
  ];

  return (
    <section
      id="how-it-works"
      className="max-w-6xl mx-auto px-4 sm:px-6 py-14 border-t border-slate-200"
    >
      <div className="max-w-2xl mb-10">
        <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 mb-2">
          كيف تعمل المنصة في ثلاث خطوات
        </h2>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          صُمّمت لتوفير وقت المدرس في التصحيح المبدئي مع بقاء القرار والاعتماد النهائي بيد المستر دائماً.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {steps.map((step) => (
          <div
            key={step.index}
            className="pt-5 border-t border-slate-200"
          >
            <h3 className="text-base font-semibold text-slate-900 mb-2">
              {step.index} {step.title}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {step.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
