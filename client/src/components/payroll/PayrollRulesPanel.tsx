import React from 'react';
import { ChevronDown, Clock3, Layers3, Lightbulb } from 'lucide-react';

const rules = [
  {
    title: 'Vận hành & quản trị',
    detail: 'Định mức chuẩn 660 giờ/kỳ cấu hình (hệ số 1:1). Quản lý được nhân thêm hệ số quy mô dự án (mặc định ×1,2) và phụ cấp thâm niên.',
    badge: '1:1 · 660h',
    Icon: Clock3,
    cardClass: 'border-indigo-200 bg-indigo-50/70 dark:border-indigo-900/60 dark:bg-indigo-950/30',
    iconClass: 'text-indigo-600 dark:text-indigo-400',
    badgeClass: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300',
  },
  {
    title: 'Dự án cốt lõi',
    detail: '200 giờ làm thực tế quy đổi thành 600 giờ chuẩn (hệ số 1:3). Lương dự án điều chỉnh theo hệ số Hạng KPI (S ×1,2 · A ×1,1 · B ×1,0 · C ×0,9 · D ×0,8).',
    badge: '1:3 · 600h',
    Icon: Layers3,
    cardClass: 'border-violet-200 bg-violet-50/70 dark:border-violet-900/60 dark:bg-violet-950/30',
    iconClass: 'text-violet-600 dark:text-violet-400',
    badgeClass: 'bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300',
  },
  {
    title: 'R&D & sáng kiến',
    detail: 'Định mức tối đa 500 giờ/kỳ cấu hình. Phần giờ vượt trần 500h được ghi nhận nhưng không cộng vào lương quy đổi.',
    badge: 'Trần 500h',
    Icon: Lightbulb,
    cardClass: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300',
  },
];

export const PayrollRulesPanel: React.FC = () => (
  <details className="group rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
      <span>
        <span className="block text-sm font-bold text-slate-900 dark:text-white">Quy tắc định mức &amp; tính lương 3P</span>
        <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
          Tổng định mức chuẩn 1.760 giờ quy đổi / kỳ cấu hình · Phân biệt Tỷ lệ đạt định mức giờ và Hạng KPI
        </span>
      </span>
      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-3 border-t border-slate-100 p-4 dark:border-slate-800">
      <div className="grid gap-3 sm:grid-cols-3">
        {rules.map(({ title, detail, badge, Icon, cardClass, iconClass, badgeClass }) => (
          <div
            key={title}
            className={`rounded-xl border p-3 ${cardClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Icon className={`h-4 w-4 ${iconClass}`} />
                {title}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                {badge}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-400">{detail}</p>
          </div>
        ))}
      </div>
      <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
        <strong>Lưu ý chỉ số:</strong> <em>Tỷ lệ đạt định mức giờ</em> phản ánh tổng giờ quy đổi so với định mức 1.760h,
        còn <em>Hạng KPI</em> được tính từ tỷ lệ hoàn thành công việc (40%), tỷ lệ đúng hạn (40%) và điểm thưởng/phạt (20%).
        Vì vậy, một nhân sự có thể đạt tỷ lệ giờ cao nhưng hạng KPI ở mức C/D nếu có công việc trễ hạn.
      </p>
    </div>
  </details>
);
