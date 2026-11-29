import React, { useEffect, useState } from 'react';
import api from '@/services/apiClient';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, TrendingDown } from 'lucide-react';

interface BurndownPoint {
  date: string;
  label: string;
  idealRemaining: number;
  actualRemaining: number | null;
  predictedRemaining: number | null;
}

interface BurndownData {
  hasEnoughData: boolean;
  insufficientData?: boolean;
  reasons?: string[];
  message?: string;
  startDate: string;
  endDate: string;
  totalEstimatedHours: number;
  currentRemainingHours: number;
  burnRate7Days: number;
  predictedEndDate: string | null;
  actualCompletedDate?: string | null;
  series: BurndownPoint[];
}

interface EvmData {
  hasEnoughData: boolean;
  insufficientData?: boolean;
  reasons?: string[];
  dataQualityWarnings?: string[];
  message?: string;
  hourlyRate: number;
  plannedPercent: number;
  BAC: number;
  PV: number;
  EV: number;
  AC: number;
  acSource?: 'TASK_ACTUAL_HOURS' | 'WORK_LOG' | 'NONE';
  SPI: number | null;
  CPI: number | null;
  EAC: number | null;
  VAC: number | null;
  nullReasons: {
    SPI?: string;
    CPI?: string;
    EAC?: string;
    VAC?: string;
  };
  interpretations: string[];
  statusSummary: 'ON_TRACK' | 'WARNING' | 'CRITICAL' | 'INSUFFICIENT_DATA';
}

interface BurndownEvmPanelProps {
  projectId: string;
  canViewEvm: boolean;
}

function formatVnd(amount: number | null): string {
  if (amount === null) return 'N/A';
  return `${amount.toLocaleString('vi-VN')} đ`;
}

export const BurndownEvmPanel: React.FC<BurndownEvmPanelProps> = ({ projectId, canViewEvm }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [burndown, setBurndown] = useState<BurndownData | null>(null);
  const [evm, setEvm] = useState<EvmData | null>(null);
  const [evmForbidden, setEvmForbidden] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      setEvmForbidden(false);
      try {
        const bdRes = await api.get<{ project?: unknown; burndown: BurndownData }>(
          `/reports/projects/${projectId}/burndown`
        );
        const bdPayload = (bdRes.data as any)?.data ?? bdRes.data;
        if (active) {
          setBurndown(bdPayload?.burndown ?? null);
        }

        if (canViewEvm) {
          try {
            const evmRes = await api.get<{ project?: unknown; evm: EvmData }>(
              `/reports/projects/${projectId}/evm`
            );
            const evmPayload = (evmRes.data as any)?.data ?? evmRes.data;
            if (active) setEvm(evmPayload?.evm ?? null);
          } catch (evmErr: any) {
            if (evmErr?.response?.status === 403) {
              if (active) setEvmForbidden(true);
            }
          }
        }
      } catch (err: any) {
        if (active) {
          setError(err?.response?.data?.message || err?.message || 'Không thể tải dữ liệu Burndown & EVM.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchData();
    return () => {
      active = false;
    };
  }, [projectId, canViewEvm, retryTick]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-500 mb-3" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Đang tính toán biểu đồ Burndown & chỉ số EVM...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => setRetryTick((t) => t + 1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* PHẦN 1: BIỂU ĐỒ BURNDOWN */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-indigo-500" />
              <span>Biểu đồ Burndown dự án (Giờ ước lượng còn lại)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              So sánh tiến độ đốt giờ thực tế với đường lý tưởng và dự báo theo tốc độ 7 ngày gần nhất.
            </p>
          </div>
          {burndown?.hasEnoughData && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
                Còn lại: <strong>{burndown.currentRemainingHours}h</strong> / {burndown.totalEstimatedHours}h
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium">
                Tốc độ 7 ngày: <strong>{burndown.burnRate7Days}h/ngày</strong>
              </span>
              {burndown.currentRemainingHours === 0 ? (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-medium">
                  Đã hoàn thành
                  {burndown.actualCompletedDate ? (
                    <>: <strong>{new Date(burndown.actualCompletedDate).toLocaleDateString('vi-VN')}</strong></>
                  ) : null}
                </span>
              ) : burndown.predictedEndDate ? (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-medium">
                  Dự kiến xong: <strong>{new Date(burndown.predictedEndDate).toLocaleDateString('vi-VN')}</strong>
                </span>
              ) : null}
            </div>
          )}
        </div>

        {!burndown?.hasEnoughData ? (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-5 space-y-2 text-sm text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 font-bold">
              <Info className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Chưa đủ dữ liệu để vẽ biểu đồ Burndown</span>
            </div>
            {burndown?.reasons && burndown.reasons.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                {burndown.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-amber-800 dark:text-amber-300">
                {burndown?.message || 'Dự án chưa đủ dữ liệu để vẽ biểu đồ Burndown.'}
              </p>
            )}
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300/90">
              Gợi ý: Nhập ngày bắt đầu/hạn chót và giờ ước lượng cho task.
            </p>
          </div>
        ) : (
          <>
            {burndown.insufficientData && burndown.reasons && burndown.reasons.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Dữ liệu được suy ra/tạm tính một phần:</span>
                </p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {burndown.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={burndown.series} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} unit="h" />
                <Tooltip
                  formatter={(value: any, name: any) => [`${value} giờ`, name]}
                  labelFormatter={(label) => `Ngày ${label}`}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="idealRemaining"
                  name="Đường lý tưởng"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="actualRemaining"
                  name="Thực tế còn lại"
                  stroke="#4f46e5"
                  strokeWidth={2.5}
                  dot={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedRemaining"
                  name="Dự đoán (7 ngày)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          </>
        )}
      </section>

      {/* PHẦN 2: CHỈ SỐ EVM (CHỈ ADMIN / MANAGER) */}
      {canViewEvm && !evmForbidden && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-5 h-5 text-emerald-500" />
                <span>Quản trị giá trị thu được (Earned Value Management - EVM)</span>
              </h2>
              {evm && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Đơn giá giờ áp dụng: <strong>{evm.hourlyRate.toLocaleString('vi-VN')} đ/giờ</strong> • Tiến độ kế hoạch đến hôm nay: <strong>{evm.plannedPercent}%</strong>
                </p>
              )}
            </div>
          </div>

          {!evm?.hasEnoughData ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-5 space-y-2 text-sm text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <Info className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Chưa đủ dữ liệu để tính chỉ số EVM</span>
              </div>
              {evm?.reasons && evm.reasons.length > 0 ? (
                <ul className="list-disc pl-5 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                  {evm.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {evm?.message || 'Dự án chưa đủ dữ liệu để tính chỉ số EVM.'}
                </p>
              )}
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300/90">
                Gợi ý: Nhập ngày bắt đầu/hạn chót và giờ ước lượng cho task.
              </p>
            </div>
          ) : (
            <>
              {evm.dataQualityWarnings && evm.dataQualityWarnings.length > 0 && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/30 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Cảnh báo chất lượng dữ liệu giờ công:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {evm.dataQualityWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
              {evm.reasons && evm.reasons.length > 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Lưu ý dữ liệu EVM:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {evm.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">PV (Giá trị kế hoạch)</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">{formatVnd(evm.PV)}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">BAC: {formatVnd(evm.BAC)}</p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">EV (Giá trị thu được)</p>
                  <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatVnd(evm.EV)}</p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">AC (Chi phí thực tế)</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">{formatVnd(evm.AC)}</p>
                  {evm.acSource && evm.acSource !== 'NONE' && (
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Nguồn: {evm.acSource === 'WORK_LOG' ? 'WorkLog' : 'actualHours'}
                    </p>
                  )}
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    evm.SPI === null
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                      : evm.SPI < 0.9
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40'
                      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40'
                  }`}
                >
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">SPI (Hiệu suất tiến độ)</p>
                  <p
                    className={`text-lg font-extrabold mt-1 ${
                      evm.SPI === null
                        ? 'text-slate-500'
                        : evm.SPI < 0.9
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {evm.SPI ?? 'N/A'}
                  </p>
                  {evm.nullReasons.SPI && <p className="text-[10px] text-slate-400 mt-0.5">{evm.nullReasons.SPI}</p>}
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    evm.CPI === null
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                      : evm.CPI < 0.9
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40'
                      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40'
                  }`}
                >
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">CPI (Hiệu suất chi phí)</p>
                  <p
                    className={`text-lg font-extrabold mt-1 ${
                      evm.CPI === null
                        ? 'text-slate-500'
                        : evm.CPI < 0.9
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {evm.CPI ?? 'N/A'}
                  </p>
                  {evm.nullReasons.CPI && <p className="text-[10px] text-slate-400 mt-0.5">{evm.nullReasons.CPI}</p>}
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">EAC (Dự báo tổng chi phí)</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">{formatVnd(evm.EAC)}</p>
                  {evm.VAC !== null && (
                    <p className={`text-[10px] mt-0.5 font-semibold ${evm.VAC < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      VAC: {formatVnd(evm.VAC)}
                    </p>
                  )}
                </div>
              </div>

              {/* Câu diễn giải quy tắc */}
              <div
                className={`rounded-xl border p-4 space-y-1.5 text-xs ${
                  evm.statusSummary === 'CRITICAL' || evm.statusSummary === 'WARNING'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                    : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {evm.statusSummary === 'ON_TRACK' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>Nhận định tự động</span>
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  {evm.interpretations.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};
