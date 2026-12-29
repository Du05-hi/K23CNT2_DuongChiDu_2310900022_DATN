import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  Plus,
  Clock,
  Paperclip,
  Users,
  Search,
  SlidersHorizontal,
  Flame,
  UserCheck,
  RotateCcw,
  FileSpreadsheet,
  Printer,
  X,
  AlertTriangle,
  BarChart3,
  Mic,
  Scale,
  Sparkles,
  Lock,
  ShieldCheck,
  Flag,
  LayoutGrid,
  CalendarRange,
  TrendingDown,
  Loader2,
  ListChecks,
  FolderTree,
  Calendar,
} from 'lucide-react';
import { GanttChart } from '@/components/GanttChart';
import { BurndownEvmPanel } from '@/components/BurndownEvmPanel';
import ProjectAiReportModal from '@/components/ProjectAiReportModal';
import AssigneeSuggestionBox from '@/components/AssigneeSuggestionBox';
import { useSocket } from '@/hooks/useSocket';
import taskService, { type Task, type Milestone } from '@/services/taskService';
import projectService from '@/services/projectService';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import TaskDetailsModal from '@/components/TaskDetailsModal';
import CountdownBadge from '@/components/ui/CountdownBadge';
import { formatDateTime, fromDatetimeLocalToIso } from '@/utils/deadline';
import { apiClient, unwrap } from '@/services/apiClient';
import type { User, ProjectStatus } from '@/types';
import VoiceCommandModal from '@/components/calendar/VoiceCommandModal';
import type { ParsedVoiceCommand } from '@/components/calendar/voiceCommandUtils';
import WorkloadHeatmapModal from '@/components/workload/WorkloadHeatmapModal';
import {
  PROJECT_STATUS_LABELS,
  TASK_PRIORITY_MAP,
  TASK_STATUS_OPTIONS,
} from '@/constants/taskLabels';

class PanelErrorBoundary extends React.Component<
  { fallbackTitle: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { fallbackTitle: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Lỗi hiển thị thành phần.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm space-y-2">
          <p className="font-semibold">{this.props.fallbackTitle}</p>
          <p className="text-xs opacity-90">{this.state.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

interface KanbanTask {
  id: string;
  title: string;
  description: string;
  status: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  category?: 'CORE_PROJECT' | 'RD' | 'OPERATIONS' | null;
  position: number;
  estimatedHours?: number | null;
  actualHours?: number | null;
  completedAt?: string | null;
  assigneeId?: string | null;
  assignee: string;
  reviewerId?: string | null;
  reviewerName?: string | null;
  milestoneId?: string | null;
  milestoneTitle?: string | null;
  rejectReason?: string | null;
  blockingTaskTitle?: string | null;
  isBlocked?: boolean;
  dueDate: string;
  dueDateValue?: string;
  attachmentsCount: number;
  parentId?: string | null;
  parentTaskTitle?: string | null;
  isParent?: boolean;
  subtasksCount?: number;
  doneSubtasksCount?: number;
  checklistsCount?: number;
  doneChecklistsCount?: number;
}

const toKanbanTask = (task: Task, previous?: KanbanTask): KanbanTask => {
  const isParentFlag = task.isParent ?? (task.subtasks && task.subtasks.length > 0) ?? previous?.isParent ?? false;
  const subtasks = task.subtasks || [];
  const subtasksCount = task._count?.subtasks ?? subtasks.length ?? previous?.subtasksCount ?? 0;
  const doneSubtasksCount =
    subtasks.length > 0
      ? subtasks.filter((s: any) => s.status === 'DONE').length
      : previous?.doneSubtasksCount ?? 0;

  const checklists = task.checklists || [];
  const checklistsCount = task._count?.checklists ?? checklists.length ?? previous?.checklistsCount ?? 0;
  const doneChecklistsCount =
    checklists.length > 0
      ? checklists.filter((c) => c.isCompleted).length
      : previous?.doneChecklistsCount ?? 0;

  // Tính toán trạng thái bị chặn theo đúng quy tắc backend
  const blockedByDeps = (task.dependencies || []).filter(
    (d) => d.type === 'BLOCKED_BY' && d.dependsOnTask?.status !== 'DONE'
  );
  const blockedByBlocks = (task.dependedBy || []).filter(
    (d) => d.type === 'BLOCKS' && d.task?.status !== 'DONE'
  );
  const firstBlockingTask = blockedByDeps[0]?.dependsOnTask || blockedByBlocks[0]?.task;
  const isBlocked =
    task.dependencies || task.dependedBy
      ? Boolean(firstBlockingTask)
      : previous?.isBlocked ?? false;
  const blockingTaskTitle = firstBlockingTask?.title || (isBlocked ? previous?.blockingTaskTitle || null : null);

  return {
    id: task.id,
    title: task.title,
    description: task.description || '',
    status: task.status,
    priority: task.priority,
    category: task.category ?? previous?.category,
    position: task.position ?? previous?.position ?? 0,
    estimatedHours: task.estimatedHours ?? previous?.estimatedHours,
    actualHours: task.actualHours ?? previous?.actualHours,
    completedAt: task.completedAt ?? previous?.completedAt,
    assigneeId: task.assigneeId,
    assignee: task.assignee?.name || 'Chưa giao',
    reviewerId: task.reviewerId ?? task.reviewer?.id ?? previous?.reviewerId ?? null,
    reviewerName: task.reviewer?.name ?? previous?.reviewerName ?? null,
    milestoneId: task.milestoneId ?? task.milestone?.id ?? previous?.milestoneId ?? null,
    milestoneTitle: task.milestone?.title ?? previous?.milestoneTitle ?? null,
    rejectReason: task.rejectReason ?? previous?.rejectReason ?? null,
    isBlocked,
    blockingTaskTitle,
    dueDate: task.dueDate ? formatDateTime(task.dueDate) : 'Chưa đặt hạn',
    dueDateValue: task.dueDate,
    attachmentsCount: task._count?.attachments ?? task.attachments?.length ?? previous?.attachmentsCount ?? 0,
    parentId: task.parentId ?? previous?.parentId ?? null,
    parentTaskTitle: task.parentTask?.title ?? previous?.parentTaskTitle ?? null,
    isParent: isParentFlag,
    subtasksCount,
    doneSubtasksCount,
    checklistsCount,
    doneChecklistsCount,
  };
};

export const KanbanPage: React.FC = () => {
  const { id: projectId } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightTaskId = searchParams.get('highlightTaskId');

  const navigate = useNavigate();
  const missingProjectRedirected = useRef(false);
  const redirectMissingProject = useCallback(
    (error: unknown) => {
      const responseStatus =
        typeof error === 'object' && error !== null && 'response' in error
          ? (error as { response?: { status?: number } }).response?.status
          : undefined;
      if (responseStatus !== 404 || missingProjectRedirected.current) return false;
      missingProjectRedirected.current = true;
      toast.info('Dự án không tồn tại. Đã quay về Lịch.');
      navigate('/calendar', { replace: true });
      return true;
    },
    [navigate]
  );

  const { joinProject, leaveProject, socket } = useSocket();
  const { user } = useAuth();
  const canManageTasks = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  // Task & Project Data State
  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(true);
  const [updatingTaskIds, setUpdatingTaskIds] = useState<Record<string, boolean>>({});
  const [projectDetails, setProjectDetails] = useState<any>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(highlightTaskId);

  // View Tab State
  const [activeView, setActiveView] = useState<'kanban' | 'gantt' | 'evm'>('kanban');

  // Task Risk State
  const [riskMap, setRiskMap] = useState<
    Record<
      string,
      {
        score: number;
        level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
        factors: Array<{ key: string; label: string; points: number; detail: string }>;
      }
    >
  >({});
  const [highRiskOnly, setHighRiskOnly] = useState(false);

  // Filters State
  const [searchText, setSearchText] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [deadlineFilter, setDeadlineFilter] = useState<'ALL' | 'OVERDUE' | 'UPCOMING' | 'NO_DUE'>('ALL');
  const [wbsFilter, setWbsFilter] = useState<'ALL' | 'PARENT_ONLY' | 'CHILD_ONLY'>('ALL');
  const [onlyMyTasks, setOnlyMyTasks] = useState(false);
  const [urgentOrOverdue, setUrgentOrOverdue] = useState(false);
  const [milestonesList, setMilestonesList] = useState<Milestone[]>([]);
  const [milestoneFilter, setMilestoneFilter] = useState('ALL');
  const [dependencyFilter, setDependencyFilter] = useState<'ALL' | 'READY' | 'BLOCKED'>('ALL');

  // Modal & Quick Create State
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isAiReportModalOpen, setIsAiReportModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isWorkloadModalOpen, setIsWorkloadModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<Task['priority']>('MEDIUM');
  const [newTaskCategory, setNewTaskCategory] = useState<'CORE_PROJECT' | 'RD' | 'OPERATIONS'>('CORE_PROJECT');
  const [newTaskStartDate, setNewTaskStartDate] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState('');
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [users, setUsers] = useState<Pick<User, 'id' | 'name' | 'email'>[]>([]);
  const [activeColumn, setActiveColumn] = useState<KanbanTask['status'] | null>(null);

  // 1. Fetch Users for Assignment
  useEffect(() => {
    if (!canManageTasks) {
      setUsers([]);
      return;
    }

    let active = true;
    apiClient
      .get<User[]>('/users', { params: { limit: 1000, isActive: true } })
      .then(({ data }) => {
        if (active) {
          setUsers((Array.isArray(data) ? data : []).map(({ id, name, email }) => ({ id, name, email })));
        }
      })
      .catch((error: unknown) => {
        console.error('Không thể tải danh sách người thực hiện:', error);
      });

    return () => {
      active = false;
    };
  }, [canManageTasks]);

  // 2. Fetch Project Details, Milestones & Risks
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    projectService
      .getProjectById(projectId)
      .then((data) => {
        if (active) setProjectDetails(data);
      })
      .catch((err) => {
        if (redirectMissingProject(err)) return;
        console.warn('Không thể tải chi tiết dự án:', err);
      });

    taskService
      .getProjectMilestones(projectId)
      .then((data) => {
        if (active) setMilestonesList(data);
      })
      .catch((err) => {
        if (redirectMissingProject(err)) return;
        console.warn('Không thể tải mốc bàn giao dự án:', err);
      });

    apiClient
      .get<{
        tasks: Array<{
          taskId: string;
          score: number;
          level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
          factors: Array<{ key: string; label: string; points: number; detail: string }>;
        }>;
      }>(`/projects/${projectId}/risks`)
      .then((res) => {
        if (!active) return;
        const payload = unwrap<{
          tasks?: Array<{
            taskId: string;
            score: number;
            level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
            factors: Array<{ key: string; label: string; points: number; detail: string }>;
          }>;
        }>(res);
        const nextMap: Record<
          string,
          {
            score: number;
            level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
            factors: Array<{ key: string; label: string; points: number; detail: string }>;
          }
        > = {};
        for (const item of payload?.tasks || []) {
          nextMap[item.taskId] = {
            score: item.score,
            level: item.level,
            factors: item.factors || [],
          };
        }
        setRiskMap(nextMap);
      })
      .catch((err) => {
        if (redirectMissingProject(err)) return;
        console.warn('Không thể tải điểm rủi ro công việc:', err);
        if (active) setRiskMap({});
      });

    return () => {
      active = false;
    };
  }, [projectId, redirectMissingProject]);

  // 3. Fetch Tasks
  const loadProjectTasks = useCallback(() => {
    if (!projectId) {
      setTasks([]);
      setIsLoadingTasks(false);
      return;
    }
    setIsLoadingTasks(true);
    taskService
      .getTasksByProject(projectId)
      .then((projectTasks) => {
        const taskMap = new Map<string, string>();
        projectTasks.forEach((t) => {
          taskMap.set(t.id, t.title);
        });

        setTasks(
          projectTasks
            .map((task) => {
              const kt = toKanbanTask(task);
              if (kt.parentId && !kt.parentTaskTitle && taskMap.has(kt.parentId)) {
                kt.parentTaskTitle = taskMap.get(kt.parentId);
              }
              return kt;
            })
            .sort((a, b) => a.position - b.position)
        );
      })
      .catch((error: unknown) => {
        if (redirectMissingProject(error)) return;
        console.error('Không thể tải công việc của dự án:', error);
        toast.error('Không thể tải danh sách công việc.');
      })
      .finally(() => {
        setIsLoadingTasks(false);
      });
  }, [projectId, redirectMissingProject]);

  useEffect(() => {
    loadProjectTasks();
  }, [loadProjectTasks]);

  const handleVoiceCommand = async (cmd: ParsedVoiceCommand) => {
    if (cmd.actionType === 'CREATE_TASK' && projectId) {
      try {
        const created = await taskService.createTask({
          projectId,
          title: cmd.taskData?.title || cmd.rawText,
          priority: cmd.taskData?.priority || 'MEDIUM',
          dueDate: cmd.taskData?.dueDate,
          status: 'TODO',
        });
        setTasks((prev) => [...prev, toKanbanTask(created)]);
        toast.success(`Đã tạo công việc bằng giọng nói: "${created.title}"`);
      } catch (err: any) {
        toast.error('Lỗi khi tạo việc bằng giọng nói: ' + (err?.response?.data?.message || err.message));
      }
    } else if (cmd.actionType === 'SEARCH') {
      const clean = cmd.rawText.replace(/^(tìm|lọc)\s+/i, '').trim();
      setSearchText(clean);
      toast.info(`Đang lọc theo giọng nói: "${clean}"`);
    } else {
      setSearchText(cmd.rawText);
      toast.info(`Đã nhận diện: "${cmd.rawText}"`);
    }
  };

  // 4. Highlight Pulse & Auto-Scroll
  useEffect(() => {
    if (!highlightTaskId || tasks.length === 0) return;
    setHighlightedId(highlightTaskId);

    const scrollTimer = setTimeout(() => {
      const el = document.getElementById(`task-card-${highlightTaskId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 350);

    const clearTimer = setTimeout(() => {
      setHighlightedId(null);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('highlightTaskId');
      setSearchParams(nextParams, { replace: true });
    }, 3000);

    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [highlightTaskId, tasks.length, searchParams, setSearchParams]);

  // 5. Socket.io Realtime Sync
  useEffect(() => {
    if (projectId) {
      joinProject(projectId);
    }

    if (socket) {
      const handleTaskUpdated = (event: { projectId: string; task: Task }) => {
        if (event.projectId !== projectId || !event.task) return;
        setTasks((prev) =>
          prev.map((task) => (task.id === event.task.id ? toKanbanTask(event.task, task) : task))
        );
      };

      const handleStatusChanged = (event: { projectId: string; task?: Task }) => {
        if (event.projectId !== projectId || !event.task) return;
        setTasks((prev) =>
          prev.map((task) => (task.id === event.task!.id ? toKanbanTask(event.task!, task) : task))
        );
      };

      const handleAttachmentUpdated = (event: {
        projectId: string;
        taskId: string;
        attachmentCount: number;
      }) => {
        if (event.projectId !== projectId) return;
        setTasks((prev) =>
          prev.map((task) =>
            task.id === event.taskId ? { ...task, attachmentsCount: event.attachmentCount } : task
          )
        );
      };

      const handleTaskCreated = (task: Task) => {
        if (task.projectId !== projectId) return;
        setTasks((prev) =>
          prev.some((existing) => existing.id === task.id) ? prev : [...prev, toKanbanTask(task)]
        );
      };

      const handleTaskDeleted = (event: { taskId: string }) => {
        setTasks((prev) => prev.filter((task) => task.id !== event.taskId));
      };

      socket.on('task_updated', handleTaskUpdated);
      socket.on('task:status_changed', handleStatusChanged);
      socket.on('attachment_updated', handleAttachmentUpdated);
      socket.on('task:created', handleTaskCreated);
      socket.on('task:deleted', handleTaskDeleted);

      return () => {
        socket.off('task_updated', handleTaskUpdated);
        socket.off('task:status_changed', handleStatusChanged);
        socket.off('attachment_updated', handleAttachmentUpdated);
        socket.off('task:created', handleTaskCreated);
        socket.off('task:deleted', handleTaskDeleted);
        if (projectId) {
          leaveProject(projectId);
        }
      };
    }
  }, [projectId, joinProject, leaveProject, socket]);

  // Move / Drag-Drop Status Handler with Rollback on Error
  const moveTask = async (
    taskId: string,
    targetStatus: KanbanTask['status'],
    targetPosition?: number
  ) => {
    const currentTask = tasks.find((task) => task.id === taskId);
    if (!currentTask) return;
    if (currentTask.status === targetStatus && targetPosition === undefined) return;
    if (updatingTaskIds[taskId]) return;

    const previousSnapshot = tasks;

    // Optimistic update while showing updating indicator
    setUpdatingTaskIds((prev) => ({ ...prev, [taskId]: true }));
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: targetStatus,
              position: targetPosition !== undefined ? targetPosition : t.position,
            }
          : t
      )
    );

    try {
      const updatedTask = await taskService.updateTaskStatus(taskId, {
        status: targetStatus,
        position: targetPosition,
      });

      setTasks((prev) =>
        prev.map((task) => (task.id === taskId ? toKanbanTask(updatedTask, task) : task))
      );

      if (projectId && socket?.connected) {
        socket.emit('task_moved', {
          projectId,
          taskId,
          status: updatedTask.status,
          position: updatedTask.position,
        });
      }

      if (targetStatus === 'DONE' && currentTask.status !== 'DONE') {
        confetti({ particleCount: 70, spread: 55, origin: { y: 0.65 } });
        toast.success('Đã hoàn thành công việc!');
      } else if (currentTask.status !== targetStatus) {
        const statusLabel =
          TASK_STATUS_OPTIONS.find((c) => c.value === targetStatus)?.label || targetStatus;
        toast.success(`Đã chuyển sang "${statusLabel}".`);
      }
    } catch (error: any) {
      // Rollback to previous state on backend rejection
      setTasks(previousSnapshot);
      const msg = error?.response?.data?.message || 'Không thể cập nhật trạng thái công việc.';
      toast.error(msg, { duration: 5000 });
    } finally {
      setUpdatingTaskIds((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  };

  const handleDragEnd = (result: DropResult) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) {
      return;
    }

    const targetStatus = destination.droppableId as KanbanTask['status'];
    void moveTask(draggableId, targetStatus, destination.index);
  };

  const handleCreateTask = async (status: KanbanTask['status']) => {
    if (!newTaskTitle.trim() || !projectId || isCreatingTask) return;
    if (newTaskStartDate && newTaskDueDate && new Date(newTaskStartDate) > new Date(newTaskDueDate)) {
      toast.error('Ngày bắt đầu phải nhỏ hơn hoặc bằng hạn hoàn thành.');
      return;
    }

    setIsCreatingTask(true);
    try {
      const task = await taskService.createTask({
        title: newTaskTitle.trim(),
        projectId,
        status,
        description: newTaskDescription.trim() || undefined,
        priority: newTaskPriority,
        category: newTaskCategory,
        startDate: newTaskStartDate ? fromDatetimeLocalToIso(newTaskStartDate) || undefined : undefined,
        dueDate: newTaskDueDate ? fromDatetimeLocalToIso(newTaskDueDate) || undefined : undefined,
        assigneeId: newTaskAssigneeId || undefined,
      });
      setTasks((prev) =>
        prev.some((existing) => existing.id === task.id) ? prev : [...prev, toKanbanTask(task)]
      );
      setNewTaskTitle('');
      setNewTaskDescription('');
      setNewTaskPriority('MEDIUM');
      setNewTaskCategory('CORE_PROJECT');
      setNewTaskStartDate('');
      setNewTaskDueDate('');
      setNewTaskAssigneeId('');
      setActiveColumn(null);
      toast.success('Đã thêm công việc mới.');
    } catch (error: any) {
      console.error('Không thể tạo công việc:', error);
      toast.error(error?.response?.data?.message || 'Không thể tạo công việc.');
    } finally {
      setIsCreatingTask(false);
    }
  };

  // Distinct assignees present in project tasks (for filter dropdown)
  const assigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.assigneeId && t.assignee && t.assignee !== 'Chưa giao') {
        map.set(t.assigneeId, t.assignee);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [tasks]);

  // Helper counts
  const myTasksCount = useMemo(() => tasks.filter((t) => t.assigneeId === user?.id).length, [tasks, user?.id]);

  const urgentOrOverdueCount = useMemo(() => {
    const now = new Date();
    return tasks.filter(
      (t) => t.priority === 'URGENT' || (t.dueDateValue && new Date(t.dueDateValue) < now && t.status !== 'DONE')
    ).length;
  }, [tasks]);

  const isAnyFilterActive =
    searchText.trim() !== '' ||
    assigneeFilter !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    deadlineFilter !== 'ALL' ||
    milestoneFilter !== 'ALL' ||
    dependencyFilter !== 'ALL' ||
    onlyMyTasks ||
    urgentOrOverdue ||
    highRiskOnly ||
    wbsFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchText('');
    setAssigneeFilter('ALL');
    setPriorityFilter('ALL');
    setDeadlineFilter('ALL');
    setMilestoneFilter('ALL');
    setDependencyFilter('ALL');
    setOnlyMyTasks(false);
    setUrgentOrOverdue(false);
    setHighRiskOnly(false);
    setWbsFilter('ALL');
  };

  // Export Project Report as CSV
  const handleExportCSV = () => {
    if (!projectId) return;
    const nowStr = new Date().toLocaleString('vi-VN');
    const projectName = projectDetails?.name || `Dự án ${projectId}`;
    const totalCount = tasks.length;
    const doneCount = tasks.filter((t) => t.status === 'DONE').length;
    const inProgressCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
    const reviewCount = tasks.filter((t) => t.status === 'REVIEW').length;
    const todoCount = tasks.filter((t) => t.status === 'TODO').length;
    const completionRate = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    const overdueTasks = tasks.filter(
      (t) => t.dueDateValue && new Date(t.dueDateValue) < new Date() && t.status !== 'DONE'
    );
    const membersList = projectDetails?.members || [];

    const escapeCsv = (str: string | number | null | undefined) => {
      if (str === null || str === undefined) return '""';
      const s = String(str).replace(/"/g, '""');
      return `"${s}"`;
    };

    let csv = '\uFEFF';
    csv += 'BÁO CÁO TIẾN ĐỘ VÀ TÌNH HÌNH DỰ ÁN\r\n';
    csv += `Tên dự án:,${escapeCsv(projectName)}\r\n`;
    csv += `Mã dự án:,${escapeCsv(projectId)}\r\n`;
    csv += `Thời gian xuất báo cáo:,${escapeCsv(nowStr)}\r\n`;
    csv += `Tổng số công việc:,${totalCount}\r\n`;
    csv += `Đã hoàn thành:,${doneCount}\r\n`;
    csv += `Đang thực hiện:,${inProgressCount}\r\n`;
    csv += `Chờ duyệt:,${reviewCount}\r\n`;
    csv += `Cần làm:,${todoCount}\r\n`;
    csv += `Tỷ lệ hoàn thành:,${completionRate}%\r\n`;
    csv += `Số lượng việc quá hạn:,${overdueTasks.length}\r\n\r\n`;

    csv += 'DANH SÁCH THÀNH VIÊN THAM GIA DỰ ÁN\r\n';
    csv += 'STT,Họ và tên,Email,Vai trò dự án\r\n';
    if (membersList.length > 0) {
      membersList.forEach((m: any, idx: number) => {
        const u = m.user || {};
        csv += `${idx + 1},${escapeCsv(u.name || 'N/A')},${escapeCsv(u.email || 'N/A')},${escapeCsv(m.role || 'MEMBER')}\r\n`;
      });
    } else {
      csv += '1,"Chưa có dữ liệu thành viên","",""\r\n';
    }
    csv += '\r\n';

    csv += 'TOÀN BỘ CÔNG VIỆC DỰ ÁN\r\n';
    csv += 'STT,Tên công việc,Người thực hiện,Mức độ ưu tiên,Hạn chót,Trạng thái\r\n';
    tasks.forEach((t, idx) => {
      const statusLabel = TASK_STATUS_OPTIONS.find((c) => c.value === t.status)?.label || t.status;
      csv += `${idx + 1},${escapeCsv(t.title)},${escapeCsv(t.assignee)},${escapeCsv(t.priority)},${escapeCsv(t.dueDate)},${escapeCsv(statusLabel)}\r\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeProjectName = (projectName || 'du-an').replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF-]/g, '_');
    a.download = `Bao_cao_tien_do_${safeProjectName}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Đã xuất báo cáo tiến độ dạng file CSV thành công.');
  };

  // Summary metrics
  const totalTasksCount = tasks.length;
  const inProgressTasksCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const reviewTasksCount = tasks.filter((t) => t.status === 'REVIEW').length;
  const completedTasksCount = tasks.filter((t) => t.status === 'DONE').length;
  const progressPercent = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;
  const overdueTasksList = tasks.filter(
    (t) => t.dueDateValue && new Date(t.dueDateValue) < new Date() && t.status !== 'DONE'
  );

  const projectStatusMeta = projectDetails?.status
    ? PROJECT_STATUS_LABELS[projectDetails.status as ProjectStatus]
    : null;

  // Filter logic per task
  const matchesFilters = useCallback(
    (task: KanbanTask) => {
      const query = searchText.trim().toLocaleLowerCase('vi');
      if (priorityFilter !== 'ALL' && task.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'ALL') {
        if (assigneeFilter === 'UNASSIGNED' && task.assigneeId) return false;
        if (assigneeFilter !== 'UNASSIGNED' && task.assigneeId !== assigneeFilter) return false;
      }
      if (deadlineFilter !== 'ALL') {
        const now = new Date();
        const due = task.dueDateValue ? new Date(task.dueDateValue) : null;
        if (deadlineFilter === 'NO_DUE' && due) return false;
        if (deadlineFilter === 'OVERDUE' && (!due || due >= now || task.status === 'DONE')) return false;
        if (deadlineFilter === 'UPCOMING') {
          const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
          if (!due || due < now || due > in3Days || task.status === 'DONE') return false;
        }
      }
      if (milestoneFilter !== 'ALL' && task.milestoneId !== milestoneFilter) return false;
      if (dependencyFilter === 'READY' && task.isBlocked) return false;
      if (dependencyFilter === 'BLOCKED' && !task.isBlocked) return false;
      if (onlyMyTasks && task.assigneeId !== user?.id) return false;
      if (highRiskOnly) {
        const risk = riskMap[task.id];
        if (!risk || (risk.level !== 'HIGH' && risk.level !== 'CRITICAL')) return false;
      }
      if (urgentOrOverdue) {
        const isOverdue = task.dueDateValue && new Date(task.dueDateValue) < new Date() && task.status !== 'DONE';
        const isUrgent = task.priority === 'URGENT';
        if (!isOverdue && !isUrgent) return false;
      }
      if (wbsFilter === 'PARENT_ONLY') {
        if (!task.isParent && (!task.subtasksCount || task.subtasksCount === 0)) return false;
      } else if (wbsFilter === 'CHILD_ONLY') {
        if (!task.parentId) return false;
      }
      if (query) {
        const matchesSearch = [task.title, task.description, task.assignee, task.parentTaskTitle || ''].some(
          (value) => value.toLocaleLowerCase('vi').includes(query)
        );
        if (!matchesSearch) return false;
      }
      return true;
    },
    [
      searchText,
      priorityFilter,
      assigneeFilter,
      deadlineFilter,
      milestoneFilter,
      dependencyFilter,
      onlyMyTasks,
      user?.id,
      highRiskOnly,
      riskMap,
      urgentOrOverdue,
      wbsFilter,
    ]
  );

  return (
    <div className="mx-auto flex min-h-[calc(100vh-6rem)] max-w-7xl flex-col space-y-5">
      {/* PHẦN ĐẦU TRANG */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/projects')}
              className="mt-0.5 shrink-0 rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 shadow-xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Quay lại danh sách dự án"
              aria-label="Quay lại danh sách dự án"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {projectDetails?.name || 'Bảng Kanban Dự án'}
                </h1>
                {projectStatusMeta && (
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${projectStatusMeta.badgeClass}`}>
                    {projectStatusMeta.label}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Thời gian thực
                </span>
              </div>
              <p className="line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                {projectDetails?.description || 'Theo dõi tiến độ, phân công và cập nhật công việc của dự án.'}
              </p>
            </div>
          </div>

          {/* Action Buttons: Clear Primary vs Secondary hierarchy */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManageTasks && activeView === 'kanban' && (
              <button
                type="button"
                onClick={() => {
                  setActiveColumn('TODO');
                  setNewTaskTitle('');
                  setNewTaskDescription('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                Thêm công việc
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsWorkloadModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Xem bản đồ tải công việc nhân sự"
            >
              <Scale className="h-3.5 w-3.5 text-amber-600" />
              <span>Cân bằng tải</span>
            </button>

            <button
              type="button"
              onClick={() => setIsVoiceModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Tạo việc hoặc lọc bằng giọng nói"
            >
              <Mic className="h-3.5 w-3.5 text-rose-500" />
              <span>Giọng nói</span>
            </button>

            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Xuất báo cáo tiến độ dự án"
            >
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
              <span>Xuất báo cáo</span>
            </button>

            {canManageTasks && (
              <button
                type="button"
                onClick={() => setIsAiReportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                title="Tạo báo cáo điều hành dự án bằng AI"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Báo cáo AI</span>
              </button>
            )}
          </div>
        </div>

        {/* Tổng quan nhanh */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Tổng công việc</span>
            <p className="text-base font-bold text-slate-900 dark:text-white">{totalTasksCount}</p>
          </div>
          <div className="rounded-xl bg-indigo-50/60 px-3 py-2 dark:bg-indigo-950/30">
            <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">Đang thực hiện</span>
            <p className="text-base font-bold text-indigo-700 dark:text-indigo-300">{inProgressTasksCount}</p>
          </div>
          <div className="rounded-xl bg-amber-50/70 px-3 py-2 dark:bg-amber-950/30">
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Chờ duyệt</span>
            <p className="text-base font-bold text-amber-800 dark:text-amber-300">{reviewTasksCount}</p>
          </div>
          <div className="rounded-xl bg-emerald-50/70 px-3 py-2 dark:bg-emerald-950/30">
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              Hoàn thành ({progressPercent}%)
            </span>
            <p className="text-base font-bold text-emerald-700 dark:text-emerald-300">{completedTasksCount}</p>
          </div>
        </div>
      </header>

      {/* CHUYỂN CHẾ ĐỘ XEM */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveView('kanban')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
            activeView === 'kanban'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          <span>Bảng Kanban</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('gantt')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
            activeView === 'gantt'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <CalendarRange className="h-4 w-4" />
          <span>Biểu đồ Gantt</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('evm')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
            activeView === 'evm'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <TrendingDown className="h-4 w-4" />
          <span>Burndown & EVM</span>
        </button>
      </div>

      {activeView === 'gantt' && projectId && (
        <PanelErrorBoundary fallbackTitle="Không thể hiển thị biểu đồ Gantt">
          <GanttChart projectId={projectId} />
        </PanelErrorBoundary>
      )}

      {activeView === 'evm' && projectId && (
        <PanelErrorBoundary fallbackTitle="Không thể hiển thị bảng Burndown & EVM">
          <BurndownEvmPanel projectId={projectId} canViewEvm={canManageTasks} />
        </PanelErrorBoundary>
      )}

      {activeView === 'kanban' && (
        <>
          {/* THANH CÔNG CỤ TÌM KIẾM & BỘ LỌC */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 space-y-3">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Tìm kiếm theo tên công việc, mô tả hoặc người thực hiện..."
                  aria-label="Tìm kiếm công việc"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Người thực hiện */}
                <select
                  aria-label="Lọc theo người thực hiện"
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="ALL">Mọi người thực hiện</option>
                  <option value="UNASSIGNED">Chưa giao việc</option>
                  {assigneeOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>

                {/* Mức ưu tiên */}
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    aria-label="Lọc theo mức ưu tiên"
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="ALL">Mọi mức ưu tiên</option>
                    <option value="URGENT">Khẩn cấp</option>
                    <option value="HIGH">Cao</option>
                    <option value="MEDIUM">Trung bình</option>
                    <option value="LOW">Thấp</option>
                  </select>
                </div>

                {/* Thời hạn */}
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    aria-label="Lọc theo thời hạn"
                    value={deadlineFilter}
                    onChange={(e) => setDeadlineFilter(e.target.value as any)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="ALL">Mọi thời hạn</option>
                    <option value="OVERDUE">Đã quá hạn</option>
                    <option value="UPCOMING">Sắp đến hạn (3 ngày)</option>
                    <option value="NO_DUE">Chưa đặt hạn</option>
                  </select>
                </div>

                {/* Mốc dự án */}
                {milestonesList.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Flag className="h-3.5 w-3.5 text-violet-500" />
                    <select
                      aria-label="Lọc theo mốc dự án"
                      value={milestoneFilter}
                      onChange={(e) => setMilestoneFilter(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="ALL">Mọi mốc dự án</option>
                      {milestonesList.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isAnyFilterActive && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Xóa bộ lọc
                  </button>
                )}
              </div>
            </div>

            {/* Lọc nhanh */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setOnlyMyTasks(!onlyMyTasks)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                  onlyMyTasks
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Việc của tôi ({myTasksCount})
              </button>

              <button
                type="button"
                onClick={() => setUrgentOrOverdue(!urgentOrOverdue)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                  urgentOrOverdue
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Flame className={`h-3.5 w-3.5 ${urgentOrOverdue ? 'text-white' : 'text-rose-500'}`} />
                Khẩn cấp / Quá hạn ({urgentOrOverdueCount})
              </button>

              <button
                type="button"
                onClick={() => setDependencyFilter(dependencyFilter === 'BLOCKED' ? 'ALL' : 'BLOCKED')}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                  dependencyFilter === 'BLOCKED'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                Đang bị chặn
              </button>

              <button
                type="button"
                onClick={() => setHighRiskOnly(!highRiskOnly)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                  highRiskOnly
                    ? 'border-orange-600 bg-orange-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <AlertTriangle className={`h-3.5 w-3.5 ${highRiskOnly ? 'text-white' : 'text-orange-500'}`} />
                Rủi ro cao
              </button>

              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setWbsFilter('ALL')}
                  className={`rounded-lg px-2 py-0.5 text-xs font-semibold transition ${
                    wbsFilter === 'ALL'
                      ? 'bg-white text-slate-800 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setWbsFilter('PARENT_ONLY')}
                  className={`rounded-lg px-2 py-0.5 text-xs font-semibold transition ${
                    wbsFilter === 'PARENT_ONLY'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Việc lớn
                </button>
                <button
                  type="button"
                  onClick={() => setWbsFilter('CHILD_ONLY')}
                  className={`rounded-lg px-2 py-0.5 text-xs font-semibold transition ${
                    wbsFilter === 'CHILD_ONLY'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Việc con
                </button>
              </div>
            </div>
          </div>

          {/* BẢNG KANBAN VỚI KÉO THẢ */}
          {isLoadingTasks ? (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex flex-col items-center gap-2 text-slate-500">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
                <span className="text-xs font-medium">Đang tải bảng công việc...</span>
              </div>
            </div>
          ) : (
            <DragDropContext onDragEnd={handleDragEnd}>
              <div className="flex-1 overflow-x-auto pb-4">
                <div className="grid min-w-[1040px] grid-cols-4 gap-4 lg:min-w-0">
                  {TASK_STATUS_OPTIONS.map((col) => {
                    const colTasks = tasks.filter((t) => t.status === col.value && matchesFilters(t));

                    return (
                      <div
                        key={col.value}
                        className="flex min-h-[520px] flex-col rounded-2xl border border-slate-200/90 bg-slate-100/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
                      >
                        {/* Tiêu đề cột */}
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <span className={`h-2.5 w-2.5 rounded-full ${col.dotClass}`} />
                            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                              {col.label}
                            </h3>
                          </div>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-600 shadow-xs dark:bg-slate-800 dark:text-slate-300">
                            {colTasks.length}
                          </span>
                        </div>

                        {/* Vùng thả thẻ */}
                        <Droppable droppableId={col.value}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.droppableProps}
                              className={`mt-3 flex-1 space-y-2.5 overflow-y-auto rounded-xl pr-0.5 transition-colors ${
                                snapshot.isDraggingOver ? 'bg-indigo-50/60 dark:bg-indigo-950/20' : ''
                              }`}
                            >
                              {colTasks.map((task, index) => {
                                const isHighlighted = highlightedId === task.id;
                                const isOverdue =
                                  task.dueDateValue &&
                                  new Date(task.dueDateValue) < new Date() &&
                                  task.status !== 'DONE';
                                const isUpdating = Boolean(updatingTaskIds[task.id]);
                                const canDragTask =
                                  canManageTasks ||
                                  task.assigneeId === user?.id ||
                                  task.reviewerId === user?.id;
                                const priorityMeta =
                                  TASK_PRIORITY_MAP[task.priority] || TASK_PRIORITY_MAP.MEDIUM;

                                return (
                                  <Draggable
                                    key={task.id}
                                    draggableId={task.id}
                                    index={index}
                                    isDragDisabled={!canDragTask || isUpdating}
                                  >
                                    {(dragProvided, dragSnapshot) => (
                                      <div
                                        ref={dragProvided.innerRef}
                                        {...dragProvided.draggableProps}
                                        {...dragProvided.dragHandleProps}
                                        id={`task-card-${task.id}`}
                                        onClick={() => setSelectedTaskId(task.id)}
                                        className={`group relative cursor-pointer rounded-2xl border bg-white p-3.5 shadow-xs transition-all hover:border-indigo-300 hover:shadow-md dark:bg-slate-800/95 ${
                                          dragSnapshot.isDragging
                                            ? 'rotate-1 scale-[1.02] border-indigo-500 shadow-xl ring-2 ring-indigo-500/40'
                                            : isHighlighted
                                            ? 'border-indigo-500 ring-2 ring-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/40'
                                            : 'border-slate-200/80 dark:border-slate-700/70'
                                        } ${isUpdating ? 'opacity-75' : ''}`}
                                      >
                                        {/* Hàng 1: Ưu tiên + Đang cập nhật / Chuyển trạng thái */}
                                        <div className="flex items-center justify-between gap-2">
                                          <span
                                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${priorityMeta.badgeClass}`}
                                          >
                                            {priorityMeta.label}
                                          </span>

                                          {isUpdating ? (
                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                              <Loader2 className="h-3 w-3 animate-spin" />
                                              Đang cập nhật
                                            </span>
                                          ) : (
                                            <select
                                              aria-label={`Đổi trạng thái ${task.title}`}
                                              value={task.status}
                                              disabled={!canDragTask}
                                              onClick={(e) => e.stopPropagation()}
                                              onChange={(e) => {
                                                e.stopPropagation();
                                                void moveTask(task.id, e.target.value as KanbanTask['status']);
                                              }}
                                              className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 outline-none hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                            >
                                              {TASK_STATUS_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                  {opt.shortLabel}
                                                </option>
                                              ))}
                                            </select>
                                          )}
                                        </div>

                                        {/* Tiêu đề công việc */}
                                        <h4 className="mt-2 line-clamp-2 text-xs font-bold leading-snug text-slate-900 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-400">
                                          {task.title}
                                        </h4>

                                        {/* Các dấu hiệu quan trọng: Bị chặn, Quá hạn, Chờ duyệt */}
                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                          {task.isBlocked && task.status !== 'DONE' && (
                                            <span
                                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
                                              title={`Bị chặn bởi: ${task.blockingTaskTitle || 'Công việc tiền đề'}`}
                                            >
                                              <Lock className="h-3 w-3 shrink-0" />
                                              <span className="truncate max-w-[160px]">
                                                Bị chặn: {task.blockingTaskTitle || 'Tiền đề'}
                                              </span>
                                            </span>
                                          )}

                                          {isOverdue && (
                                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                                              <AlertTriangle className="h-3 w-3 shrink-0" />
                                              Quá hạn
                                            </span>
                                          )}

                                          {col.value === 'REVIEW' && (
                                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                              <ShieldCheck className="h-3 w-3 shrink-0" />
                                              Duyệt: {task.reviewerName || 'Chưa gán'}
                                            </span>
                                          )}

                                          {riskMap[task.id] && (riskMap[task.id].level === 'HIGH' || riskMap[task.id].level === 'CRITICAL') && (
                                            <span className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
                                              <AlertTriangle className="h-3 w-3" />
                                              Rủi ro {riskMap[task.id].score}đ
                                            </span>
                                          )}
                                        </div>

                                        {/* Số lượng việc con / tiêu chí nghiệm thu / tệp */}
                                        {((task.subtasksCount ?? 0) > 0 || (task.checklistsCount ?? 0) > 0 || task.attachmentsCount > 0) && (
                                          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                                            {(task.subtasksCount ?? 0) > 0 && (
                                              <span className="inline-flex items-center gap-1" title="Công việc con">
                                                <FolderTree className="h-3 w-3 text-indigo-500" />
                                                {task.doneSubtasksCount ?? 0}/{task.subtasksCount}
                                              </span>
                                            )}
                                            {(task.checklistsCount ?? 0) > 0 && (
                                              <span className="inline-flex items-center gap-1" title="Tiêu chí nghiệm thu">
                                                <ListChecks className="h-3 w-3 text-emerald-500" />
                                                {task.doneChecklistsCount ?? 0}/{task.checklistsCount}
                                              </span>
                                            )}
                                            {task.attachmentsCount > 0 && (
                                              <span className="inline-flex items-center gap-1" title="Tệp đính kèm">
                                                <Paperclip className="h-3 w-3" />
                                                {task.attachmentsCount}
                                              </span>
                                            )}
                                          </div>
                                        )}

                                        {/* Footer: Người thực hiện + Hạn hoàn thành */}
                                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-700/60">
                                          <span className="inline-flex items-center gap-1 truncate font-medium text-slate-600 dark:text-slate-300">
                                            <Users className="h-3 w-3 shrink-0 text-slate-400" />
                                            <span className="truncate">{task.assignee}</span>
                                          </span>

                                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                                            <span
                                              className={`inline-flex items-center gap-1 ${
                                                isOverdue
                                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                                  : 'text-slate-500 dark:text-slate-400'
                                              }`}
                                            >
                                              <Clock className="h-3 w-3 shrink-0" />
                                              {task.dueDate}
                                            </span>
                                            {task.dueDateValue && (
                                              <CountdownBadge
                                                dueDate={task.dueDateValue}
                                                isCompleted={task.status === 'DONE'}
                                                completedAt={task.completedAt}
                                              />
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </Draggable>
                                );
                              })}
                              {provided.placeholder}

                              {colTasks.length === 0 && (
                                <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-400 dark:border-slate-700">
                                  {tasks.some((t) => t.status === col.value)
                                    ? 'Không có công việc khớp bộ lọc.'
                                    : 'Chưa có công việc trong cột này.'}
                                </div>
                              )}
                            </div>
                          )}
                        </Droppable>

                        {/* Thêm nhanh công việc vào cột */}
                        {canManageTasks && (
                          <div className="pt-3">
                            {activeColumn === col.value ? (
                              <div className="space-y-2.5 rounded-2xl border border-indigo-200 bg-white p-3 shadow-sm dark:border-indigo-800 dark:bg-slate-800">
                                <input
                                  type="text"
                                  value={newTaskTitle}
                                  onChange={(e) => setNewTaskTitle(e.target.value)}
                                  placeholder="Nhập tên công việc..."
                                  maxLength={200}
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleCreateTask(col.value);
                                    if (e.key === 'Escape') setActiveColumn(null);
                                  }}
                                  className="w-full rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
                                />
                                <textarea
                                  value={newTaskDescription}
                                  onChange={(e) => setNewTaskDescription(e.target.value)}
                                  placeholder="Mô tả ngắn (không bắt buộc)"
                                  maxLength={2000}
                                  rows={2}
                                  className="w-full resize-y rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <select
                                    value={newTaskPriority}
                                    onChange={(e) => setNewTaskPriority(e.target.value as Task['priority'])}
                                    aria-label="Mức độ ưu tiên"
                                    className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                                  >
                                    <option value="LOW">Thấp</option>
                                    <option value="MEDIUM">Trung bình</option>
                                    <option value="HIGH">Cao</option>
                                    <option value="URGENT">Khẩn cấp</option>
                                  </select>
                                  <select
                                    value={newTaskCategory}
                                    onChange={(e) => setNewTaskCategory(e.target.value as any)}
                                    aria-label="Loại công việc"
                                    className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                                  >
                                    <option value="CORE_PROJECT">Dự án cốt lõi</option>
                                    <option value="RD">R&D</option>
                                    <option value="OPERATIONS">Vận hành</option>
                                  </select>
                                </div>
                                <div className="grid grid-cols-1 gap-1.5">
                                  <label className="text-[11px] font-medium text-slate-500">Ngày bắt đầu (tùy chọn)</label>
                                  <input
                                    type="datetime-local"
                                    value={newTaskStartDate}
                                    onChange={(e) => setNewTaskStartDate(e.target.value)}
                                    aria-label="Ngày bắt đầu"
                                    className="w-full rounded-lg border border-slate-200 bg-transparent px-2 py-1.5 text-xs dark:border-slate-700"
                                  />
                                  <label className="text-[11px] font-medium text-slate-500">Hạn hoàn thành</label>
                                  <input
                                    type="datetime-local"
                                    value={newTaskDueDate}
                                    onChange={(e) => setNewTaskDueDate(e.target.value)}
                                    aria-label="Hạn hoàn thành"
                                    className="w-full rounded-lg border border-slate-200 bg-transparent px-2 py-1.5 text-xs dark:border-slate-700"
                                  />
                                </div>
                                <select
                                  value={newTaskAssigneeId}
                                  onChange={(e) => setNewTaskAssigneeId(e.target.value)}
                                  aria-label="Người thực hiện"
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                                >
                                  <option value="">Chưa giao người thực hiện</option>
                                  {users.map((assignee) => (
                                    <option key={assignee.id} value={assignee.id}>
                                      {assignee.name} ({assignee.email})
                                    </option>
                                  ))}
                                </select>
                                <AssigneeSuggestionBox
                                  projectId={projectId}
                                  category={newTaskCategory}
                                  priority={newTaskPriority}
                                  dueDate={newTaskDueDate || undefined}
                                  selectedAssigneeId={newTaskAssigneeId}
                                  onSelectAssignee={setNewTaskAssigneeId}
                                  enabled={canManageTasks && Boolean(projectId)}
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setActiveColumn(null)}
                                    disabled={isCreatingTask}
                                    className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
                                  >
                                    Hủy
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isCreatingTask || !newTaskTitle.trim()}
                                    onClick={() => void handleCreateTask(col.value)}
                                    className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                  >
                                    {isCreatingTask ? 'Đang tạo...' : 'Thêm'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveColumn(col.value);
                                  setNewTaskTitle('');
                                  setNewTaskDescription('');
                                  setNewTaskPriority('MEDIUM');
                                  setNewTaskStartDate('');
                                  setNewTaskDueDate('');
                                }}
                                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-xs font-semibold text-slate-500 transition hover:bg-white/70 hover:text-indigo-600 dark:border-slate-700 dark:hover:bg-slate-800/60"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Thêm công việc
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </DragDropContext>
          )}
        </>
      )}

      {/* MODAL CHI TIẾT CÔNG VIỆC */}
      {selectedTaskId && (
        <TaskDetailsModal
          taskId={selectedTaskId}
          usersList={users}
          onTaskUpdated={(updatedTask) => {
            setTasks((current) =>
              current.map((task) => (task.id === updatedTask.id ? toKanbanTask(updatedTask, task) : task))
            );
          }}
          onTaskDeleted={(deletedId) => {
            setTasks((current) => current.filter((task) => task.id !== deletedId));
          }}
          onClose={() => {
            setSelectedTaskId(null);
            loadProjectTasks();
          }}
        />
      )}

      {/* MODAL XUẤT BÁO CÁO TIẾN ĐỘ DỰ ÁN */}
      {isReportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-indigo-500/10 p-2 text-indigo-600 dark:text-indigo-400">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Báo cáo tiến độ dự án
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {projectDetails?.name || `Mã dự án: ${projectId}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReportModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[75vh] space-y-6 overflow-y-auto p-6 print:max-h-none">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 text-center dark:border-slate-700/60 dark:bg-slate-800/60">
                  <span className="block text-[11px] font-medium text-slate-500">Tổng công việc</span>
                  <span className="text-xl font-bold text-slate-900 dark:text-white">{totalTasksCount}</span>
                </div>
                <div className="rounded-2xl border border-emerald-200/60 bg-emerald-50/60 p-3.5 text-center dark:border-emerald-800/60 dark:bg-emerald-950/40">
                  <span className="block text-[11px] font-medium text-emerald-600 dark:text-emerald-400">Đã hoàn thành</span>
                  <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{completedTasksCount}</span>
                </div>
                <div className="rounded-2xl border border-indigo-200/60 bg-indigo-50/60 p-3.5 text-center dark:border-indigo-800/60 dark:bg-indigo-950/40">
                  <span className="block text-[11px] font-medium text-indigo-600 dark:text-indigo-400">Tỷ lệ hoàn thành</span>
                  <span className="text-xl font-bold text-indigo-600 dark:text-indigo-400">{progressPercent}%</span>
                </div>
                <div className="rounded-2xl border border-rose-200/60 bg-rose-50/60 p-3.5 text-center dark:border-rose-800/60 dark:bg-rose-950/40">
                  <span className="block text-[11px] font-medium text-rose-600 dark:text-rose-400">Quá hạn</span>
                  <span className="text-xl font-bold text-rose-600 dark:text-rose-400">{overdueTasksList.length}</span>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span>Tiến độ thực hiện mục tiêu</span>
                  <span>{progressPercent}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              <div>
                <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Users className="h-4 w-4 text-indigo-500" />
                  Thành viên dự án ({projectDetails?.members?.length || 0})
                </h4>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                  {projectDetails?.members && projectDetails.members.length > 0 ? (
                    projectDetails.members.map((m: any) => (
                      <div key={m.id || m.userId} className="flex items-center justify-between bg-white p-2.5 dark:bg-slate-900">
                        <div className="flex items-center gap-2">
                          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-600 dark:bg-indigo-900/60 dark:text-indigo-400">
                            {m.user?.name?.charAt(0).toUpperCase() || 'U'}
                          </div>
                          <div>
                            <span className="block font-semibold text-slate-800 dark:text-slate-200">
                              {m.user?.name || 'Thành viên'}
                            </span>
                            <span className="text-[11px] text-slate-400">{m.user?.email || ''}</span>
                          </div>
                        </div>
                        <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          {m.role === 'PROJECT_MANAGER' ? 'Quản lý dự án' : 'Thành viên'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="p-3 text-center text-xs text-slate-400">Chưa có thành viên nào tham gia</p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/50 sm:flex-row">
              <span className="text-xs text-slate-500">Hỗ trợ xuất bảng tính CSV chuẩn UTF-8 và in trực tiếp</span>
              <div className="flex w-full items-center gap-2.5 sm:w-auto">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200 sm:flex-none"
                >
                  <Printer className="h-4 w-4 text-slate-500" />
                  <span>In / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 sm:flex-none"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Xuất File CSV</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL GIỌNG NÓI AI */}
      <VoiceCommandModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        onExecuteCommand={handleVoiceCommand}
        title="Ra lệnh bằng giọng nói"
      />

      {/* MODAL CÂN BẰNG TẢI NHÂN SỰ */}
      <WorkloadHeatmapModal
        isOpen={isWorkloadModalOpen}
        onClose={() => setIsWorkloadModalOpen(false)}
        tasks={tasks}
        users={users}
        projectId={projectId}
        onRebalanceSuccess={loadProjectTasks}
      />

      {/* MODAL BÁO CÁO DỰ ÁN AI */}
      {projectId && (
        <ProjectAiReportModal
          isOpen={isAiReportModalOpen}
          onClose={() => setIsAiReportModalOpen(false)}
          projectId={projectId}
          projectName={projectDetails?.name}
        />
      )}
    </div>
  );
};

export default KanbanPage;
