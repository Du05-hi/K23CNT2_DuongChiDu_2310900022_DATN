import React, { useEffect, useMemo, useState } from 'react';
import api from '@/services/apiClient';
import { AlertTriangle, Calendar, Clock, Diamond, Flag, Info, Loader2, RefreshCw, Route } from 'lucide-react';

export interface GanttScheduledTask {
  id: string;
  title: string;
  status: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE' | string;
  priority?: string;
  parentId: string | null;
  isParent: boolean;
  milestoneId: string | null;
  assignee: {
    id: string;
    name: string;
    avatar?: string | null;
  } | null;
  durationDays: number;
  startDate: string | null;
  dueDate: string | null;
  ES: number;
  EF: number;
  LS: number;
  LF: number;
  slack: number;
  isCritical: boolean;
  unscheduled: boolean;
  inferred?: boolean;
  inferredReason?: string;
}

export interface GanttDependencyEdge {
  id?: string;
  fromTaskId: string;
  toTaskId: string;
  type: string;
}

export interface GanttMilestone {
  id: string;
  title: string;
  description?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  status: string;
}

interface GanttResponseData {
  project: {
    id: string;
    name: string;
    status: string;
    startDate?: string | null;
    endDate?: string | null;
  };
  gantt: {
    tasks: GanttScheduledTask[];
    projectDurationDays: number;
    criticalPath: Array<{ id: string; title: string; ES: number; EF: number; durationDays: number }>;
    criticalTaskIds: string[];
    dependencies: GanttDependencyEdge[];
    warnings: string[];
    insufficientData?: boolean;
    reasons?: string[];
    hasCycle: boolean;
    cycleTaskIds: string[];
    baselineStartDate: string;
  };
  milestones: GanttMilestone[];
}

interface GanttChartProps {
  projectId: string;
}

const ROW_HEIGHT = 44;
const HEADER_HEIGHT = 48;
const LEFT_COL_WIDTH = 260;
const DAY_WIDTH = 38;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const STATUS_BAR_STYLES: Record<string, { bg: string; label: string }> = {
  TODO: { bg: '#64748b', label: 'Cần làm' },
  IN_PROGRESS: { bg: '#3b82f6', label: 'Đang làm' },
  REVIEW: { bg: '#f59e0b', label: 'Chờ duyệt' },
  DONE: { bg: '#10b981', label: 'Hoàn thành' },
};

function startOfDayUtc(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function formatShortDate(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export const GanttChart: React.FC<GanttChartProps> = ({ projectId }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GanttResponseData | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [hoveredTask, setHoveredTask] = useState<{
    task: GanttScheduledTask;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const loadGantt = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get<GanttResponseData>(`/projects/${projectId}/gantt`);
        const payload = (res.data as any)?.data ?? res.data;
        if (active) {
          setData(payload ?? null);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.response?.data?.message || err?.message || 'Không thể tải dữ liệu biểu đồ Gantt.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadGantt();
    return () => {
      active = false;
    };
  }, [projectId, retryTick]);

  const timeline = useMemo(() => {
    if (!data) return null;
    const { gantt, milestones } = data;
    const baselineMs = startOfDayUtc(new Date(gantt.baselineStartDate));
    const scheduledTasks = gantt.tasks.filter((t) => !t.unscheduled);

    // Xác định số ngày hiển thị tối thiểu
    const todayMs = startOfDayUtc(new Date());
    const todayOffset = Math.floor((todayMs - baselineMs) / MS_PER_DAY);

    let maxDay = Math.max(gantt.projectDurationDays, 14);
    for (const m of milestones) {
      if (m.dueDate) {
        const offset = Math.ceil((startOfDayUtc(new Date(m.dueDate)) - baselineMs) / MS_PER_DAY) + 1;
        if (offset > maxDay) maxDay = offset;
      }
    }
    if (todayOffset >= 0 && todayOffset + 2 > maxDay) {
      maxDay = todayOffset + 2;
    }

    const totalDays = Math.min(Math.max(maxDay + 2, 14), 365);
    const days: Array<{ index: number; date: Date; label: string; isWeekStart: boolean }> = [];
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(baselineMs + i * MS_PER_DAY);
      days.push({
        index: i,
        date: d,
        label: formatShortDate(d),
        isWeekStart: d.getUTCDay() === 1 || i === 0,
      });
    }

    // Sắp xếp task: cha đứng trước con, còn lại giữ thứ tự
    const orderedTasks: GanttScheduledTask[] = [];
    const childrenByParent = new Map<string, GanttScheduledTask[]>();
    const topLevel: GanttScheduledTask[] = [];

    for (const t of gantt.tasks) {
      if (t.parentId) {
        const list = childrenByParent.get(t.parentId) || [];
        list.push(t);
        childrenByParent.set(t.parentId, list);
      } else {
        topLevel.push(t);
      }
    }
    const pushWithChildren = (t: GanttScheduledTask) => {
      orderedTasks.push(t);
      const kids = childrenByParent.get(t.id) || [];
      for (const k of kids) orderedTasks.push(k);
    };
    for (const t of topLevel) pushWithChildren(t);

    // Nếu có task con mà cha không nằm trong list
    const pushedIds = new Set(orderedTasks.map((t) => t.id));
    for (const t of gantt.tasks) {
      if (!pushedIds.has(t.id)) orderedTasks.push(t);
    }

    const rowIndexById = new Map<string, number>();
    orderedTasks.forEach((t, idx) => rowIndexById.set(t.id, idx));

    return {
      baselineMs,
      totalDays,
      days,
      todayOffset,
      orderedTasks,
      rowIndexById,
      scheduledCount: scheduledTasks.length,
    };
  }, [data]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-500 mb-3" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Đang tính toán lịch trình Gantt & Đường găng...</p>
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

  if (!data || !timeline || data.gantt.insufficientData || timeline.scheduledCount === 0) {
    const reasons = data?.gantt?.reasons?.length
      ? data.gantt.reasons
      : data?.gantt?.warnings?.length
      ? data.gantt.warnings
      : ['Chưa có công việc nào đủ thông tin ngày bắt đầu/hạn chót hoặc giờ ước lượng.'];
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-6 space-y-3 text-sm text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2 font-bold">
          <Info className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Chưa đủ dữ liệu để vẽ biểu đồ Gantt</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-xs text-amber-800 dark:text-amber-300">
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
        <p className="text-xs font-medium text-amber-700 dark:text-amber-300/90">
          Gợi ý: Nhập ngày bắt đầu/hạn chót và giờ ước lượng cho task để hệ thống tính lịch trình và đường găng.
        </p>
      </div>
    );
  }

  const { gantt, milestones } = data;
  const chartWidth = timeline.totalDays * DAY_WIDTH;
  const chartHeight = Math.max(timeline.orderedTasks.length * ROW_HEIGHT, ROW_HEIGHT * 3);

  return (
    <div className="space-y-4">
      {/* Thống kê tổng quan Gantt & Đường găng */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Tổng thời gian dự án (CPM)</p>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{gantt.projectDurationDays} ngày</p>
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
            <Route className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Công việc trên đường găng</p>
            <p className="text-lg font-bold text-rose-600 dark:text-rose-400">{gantt.criticalPath.length} công việc</p>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
            <Flag className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Mốc bàn giao (Milestones)</p>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{milestones.length} mốc</p>
          </div>
        </div>
      </div>

      {/* Danh sách cảnh báo */}
      {gantt.warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Cảnh báo lịch trình ({gantt.warnings.length})</span>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-amber-700 dark:text-amber-300/90">
            {gantt.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Chú thích màu sắc */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
        {Object.entries(STATUS_BAR_STYLES).map(([key, val]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: val.bg }} />
            {val.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm inline-block border-2 border-rose-500 bg-rose-100 dark:bg-rose-950" />
          Đường găng (Slack = 0)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Diamond className="w-3.5 h-3.5 text-purple-600 fill-purple-500" />
          Milestone
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-rose-500 inline-block" />
          Hôm nay
        </span>
      </div>

      {/* Biểu đồ Gantt (chỉ xem, cuộn ngang) */}
      {timeline.orderedTasks.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
          Dự án chưa có công việc nào để hiển thị trên biểu đồ Gantt.
        </div>
      ) : (
        <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <div className="flex" style={{ minWidth: LEFT_COL_WIDTH + chartWidth }}>
              {/* Cột trái: Danh sách công việc */}
              <div
                className="sticky left-0 z-20 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shrink-0"
                style={{ width: LEFT_COL_WIDTH }}
              >
                <div
                  className="px-4 flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-bold text-slate-700 dark:text-slate-200"
                  style={{ height: HEADER_HEIGHT }}
                >
                  <Calendar className="w-4 h-4 text-indigo-500" />
                  <span>Công việc ({timeline.orderedTasks.length})</span>
                </div>
                {timeline.orderedTasks.map((task) => (
                  <div
                    key={task.id}
                    className={`px-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/70 text-xs ${
                      task.isParent ? 'bg-slate-50/70 dark:bg-slate-800/30 font-semibold' : ''
                    } ${task.parentId ? 'pl-7' : ''}`}
                    style={{ height: ROW_HEIGHT }}
                    title={task.title}
                  >
                    <span className="truncate text-slate-800 dark:text-slate-100 pr-2">{task.title}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {task.isCritical && !task.unscheduled && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                          CPM
                        </span>
                      )}
                      {task.unscheduled && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Chưa lịch
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Cột phải: Trục thời gian + SVG Gantt */}
              <div className="relative" style={{ width: chartWidth }}>
                {/* Trục ngày/tuần */}
                <div
                  className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 relative"
                  style={{ height: HEADER_HEIGHT }}
                >
                  {timeline.days.map((d) => (
                    <div
                      key={d.index}
                      className={`shrink-0 flex flex-col items-center justify-center border-r text-[10px] ${
                        d.isWeekStart
                          ? 'border-slate-300 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200'
                          : 'border-slate-100 dark:border-slate-800/60 text-slate-400 dark:text-slate-500'
                      }`}
                      style={{ width: DAY_WIDTH }}
                    >
                      <span>{d.label}</span>
                      <span className="text-[9px] opacity-75">N{d.index + 1}</span>
                    </div>
                  ))}

                  {/* Milestones hình thoi trên trục thời gian */}
                  {milestones.map((m) => {
                    if (!m.dueDate) return null;
                    const offset = Math.floor((startOfDayUtc(new Date(m.dueDate)) - timeline.baselineMs) / MS_PER_DAY);
                    if (offset < 0 || offset >= timeline.totalDays) return null;
                    const x = offset * DAY_WIDTH + DAY_WIDTH / 2;
                    return (
                      <div
                        key={m.id}
                        className="absolute bottom-1 -translate-x-1/2 flex flex-col items-center z-10"
                        style={{ left: x }}
                        title={`Milestone: ${m.title} (${formatShortDate(new Date(m.dueDate))})`}
                      >
                        <div className="w-3 h-3 rotate-45 bg-purple-600 border-2 border-white dark:border-slate-900 shadow" />
                      </div>
                    );
                  })}
                </div>

                {/* Vùng vẽ thanh task & mũi tên phụ thuộc bằng SVG */}
                <div className="relative" style={{ height: chartHeight }}>
                  {/* Lưới nền theo ngày */}
                  <div className="absolute inset-0 flex pointer-events-none">
                    {timeline.days.map((d) => (
                      <div
                        key={d.index}
                        className={`shrink-0 h-full border-r ${
                          d.isWeekStart
                            ? 'border-slate-200 dark:border-slate-800'
                            : 'border-slate-100/80 dark:border-slate-800/40'
                        }`}
                        style={{ width: DAY_WIDTH }}
                      />
                    ))}
                  </div>

                  {/* Đường kẻ ngang từng hàng */}
                  {timeline.orderedTasks.map((t, idx) => (
                    <div
                      key={t.id}
                      className="absolute left-0 right-0 border-b border-slate-100 dark:border-slate-800/60 pointer-events-none"
                      style={{ top: idx * ROW_HEIGHT, height: ROW_HEIGHT }}
                    />
                  ))}

                  {/* Đường "Hôm nay" */}
                  {timeline.todayOffset >= 0 && timeline.todayOffset < timeline.totalDays && (
                    <div
                      className="absolute top-0 bottom-0 border-l-2 border-dashed border-rose-500 z-10 pointer-events-none"
                      style={{ left: timeline.todayOffset * DAY_WIDTH + DAY_WIDTH / 2 }}
                    >
                      <span className="absolute -top-0.5 left-1 px-1.5 py-0.5 rounded bg-rose-500 text-white text-[9px] font-bold whitespace-nowrap">
                        Hôm nay
                      </span>
                    </div>
                  )}

                  {/* SVG layer: Mũi tên phụ thuộc + Thanh task */}
                  <svg width={chartWidth} height={chartHeight} className="relative z-10 block">
                    <defs>
                      <marker
                        id="gantt-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,1 L7,4 L0,7 Z" fill="#64748b" />
                      </marker>
                      <marker
                        id="gantt-arrow-critical"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,1 L7,4 L0,7 Z" fill="#e11d48" />
                      </marker>
                    </defs>

                    {/* Vẽ mũi tên phụ thuộc */}
                    {gantt.dependencies.map((edge, idx) => {
                      const fromIdx = timeline.rowIndexById.get(edge.fromTaskId);
                      const toIdx = timeline.rowIndexById.get(edge.toTaskId);
                      if (fromIdx === undefined || toIdx === undefined) return null;

                      const fromTask = timeline.orderedTasks[fromIdx];
                      const toTask = timeline.orderedTasks[toIdx];
                      if (!fromTask || !toTask || fromTask.unscheduled || toTask.unscheduled) return null;

                      const x1 = fromTask.EF * DAY_WIDTH;
                      const y1 = fromIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                      const x2 = toTask.ES * DAY_WIDTH;
                      const y2 = toIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

                      const isCritEdge = fromTask.isCritical && toTask.isCritical;
                      const midX = x1 + 10;
                      const dPath =
                        x2 >= x1 + 6
                          ? `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2 - 2} ${y2}`
                          : `M ${x1} ${y1} L ${x1 + 10} ${y1} L ${x1 + 10} ${y1 + (y2 > y1 ? 14 : -14)} L ${x2 - 10} ${
                              y1 + (y2 > y1 ? 14 : -14)
                            } L ${x2 - 10} ${y2} L ${x2 - 2} ${y2}`;

                      return (
                        <path
                          key={edge.id || `${edge.fromTaskId}-${edge.toTaskId}-${idx}`}
                          d={dPath}
                          fill="none"
                          stroke={isCritEdge ? '#e11d48' : '#94a3b8'}
                          strokeWidth={isCritEdge ? 1.8 : 1.3}
                          markerEnd={isCritEdge ? 'url(#gantt-arrow-critical)' : 'url(#gantt-arrow)'}
                        />
                      );
                    })}

                    {/* Vẽ thanh Task */}
                    {timeline.orderedTasks.map((task, idx) => {
                      if (task.unscheduled) return null;
                      const x = task.ES * DAY_WIDTH + 2;
                      const width = Math.max(task.durationDays * DAY_WIDTH - 4, 18);
                      const y = idx * ROW_HEIGHT + (task.isParent ? 12 : 9);
                      const height = task.isParent ? ROW_HEIGHT - 24 : ROW_HEIGHT - 18;
                      const color = STATUS_BAR_STYLES[task.status]?.bg || '#64748b';

                      return (
                        <g
                          key={task.id}
                          className="cursor-pointer"
                          onMouseEnter={(e) => {
                            const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                            setHoveredTask({
                              task,
                              x: e.clientX - (rect?.left || 0),
                              y: y,
                            });
                          }}
                          onMouseLeave={() => setHoveredTask(null)}
                        >
                          <rect
                            x={x}
                            y={y}
                            width={width}
                            height={height}
                            rx={task.isParent ? 4 : 6}
                            fill={color}
                            fillOpacity={task.isParent ? 0.8 : 0.92}
                            stroke={task.isCritical ? '#e11d48' : 'transparent'}
                            strokeWidth={task.isCritical ? 2.5 : 0}
                          />
                          {width > 46 && (
                            <text
                              x={x + 8}
                              y={y + height / 2 + 4}
                              fontSize="11"
                              fontWeight="600"
                              fill="#ffffff"
                              className="pointer-events-none select-none"
                            >
                              {task.durationDays}d
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            </div>
          </div>

          {/* Tooltip khi hover thanh task */}
          {hoveredTask && (
            <div
              className="pointer-events-none absolute z-30 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-xl text-xs space-y-1"
              style={{
                left: Math.min(LEFT_COL_WIDTH + hoveredTask.x + 12, LEFT_COL_WIDTH + chartWidth - 270),
                top: Math.max(HEADER_HEIGHT + hoveredTask.y - 10, 12),
              }}
            >
              <p className="font-bold text-slate-900 dark:text-white line-clamp-2">{hoveredTask.task.title}</p>
              <p className="text-slate-500 dark:text-slate-400">
                Phụ trách: <span className="font-medium text-slate-800 dark:text-slate-200">{hoveredTask.task.assignee?.name || 'Chưa giao'}</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Trạng thái: <span className="font-medium text-slate-800 dark:text-slate-200">{STATUS_BAR_STYLES[hoveredTask.task.status]?.label || hoveredTask.task.status}</span>
              </p>
              <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                <span>ES: <strong>N{hoveredTask.task.ES}</strong></span>
                <span>EF: <strong>N{hoveredTask.task.EF}</strong></span>
                <span>LS: <strong>N{hoveredTask.task.LS}</strong></span>
                <span>LF: <strong>N{hoveredTask.task.LF}</strong></span>
                <span>Slack: <strong className={hoveredTask.task.slack === 0 ? 'text-rose-600' : 'text-emerald-600'}>{hoveredTask.task.slack} ngày</strong></span>
                <span>Thời lượng: <strong>{hoveredTask.task.durationDays} ngày</strong></span>
              </div>
              {hoveredTask.task.inferred && (
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 pt-0.5">
                  ⓘ {hoveredTask.task.inferredReason || 'Ngày bắt đầu suy ra'}
                </p>
              )}
              {hoveredTask.task.isCritical && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 pt-0.5">
                  ★ Nằm trên đường găng (Critical Path)
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
