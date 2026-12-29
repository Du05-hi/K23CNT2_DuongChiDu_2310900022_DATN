import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Flag,
  FolderTree,
  Loader2,
  Lock,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import AssigneeSuggestionBox from '@/components/AssigneeSuggestionBox';
import taskService, {
  type DependencyType,
  type Milestone,
  type Task,
  type TaskActivityItem,
  type TaskCategory,
  type TaskChecklist,
  type TaskDependency,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskDto,
  type UserSummary,
  type WorkLog,
} from '../services/taskService';
import aiService, { type SubTaskSuggestion } from '../services/aiService';
import { useAuth } from '../hooks/useAuth';
import { useTaskPermissions } from '../hooks/useTaskPermissions';
import { apiClient } from '../services/apiClient';
import CountdownBadge from './ui/CountdownBadge';
import { formatDateOnly, formatDateTime } from '@/utils/deadline';
import {
  TASK_PRIORITY_MAP,
  TASK_STATUS_MAP,
  TASK_STATUS_OPTIONS,
} from '@/constants/taskLabels';
import { TaskChecklistsAndSubtasksTab } from './task-details/TaskChecklistsAndSubtasksTab';
import { TaskDependenciesTab } from './task-details/TaskDependenciesTab';
import { TaskCommentsTab } from './task-details/TaskCommentsTab';
import { TaskActivityAndWorklogTab } from './task-details/TaskActivityAndWorklogTab';
import { AiBreakdownPreviewModal } from './task-details/AiBreakdownPreviewModal';

interface TaskDetailsModalProps {
  taskId: string;
  canEditSubtasks?: boolean;
  canAssignTask?: boolean;
  usersList?: UserSummary[];
  onTaskUpdated: (task: Task) => void;
  onTaskDeleted?: (taskId: string) => void;
  onClose: () => void;
}

type MainTabId = 'overview' | 'checklist' | 'dependencies' | 'comments' | 'activity' | 'advanced';

const personalStatusLabels: Record<TaskStatus, string> = {
  TODO: 'Cần làm',
  IN_PROGRESS: 'Đang làm',
  REVIEW: 'Chờ nghiệm thu',
  DONE: 'Hoàn thành',
};

function toLocalDateTimeInput(value?: string | Date | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function toDateInput(value?: string | Date | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function formatPersonalDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : formatDateTime(date);
}

function formatHoursLabel(hours?: number | null, emptyLabel = 'Chưa đặt'): string {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) {
    return emptyLabel;
  }
  return `${Number(hours)} giờ`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TaskDetailsModal: React.FC<TaskDetailsModalProps> = ({
  taskId,
  canEditSubtasks: canEditSubtasksOverride,
  canAssignTask: canAssignTaskOverride,
  usersList = [],
  onTaskUpdated,
  onTaskDeleted,
  onClose,
}) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [task, setTask] = useState<Task | null>(null);
  const permissions = useTaskPermissions(task, user);
  const canEditOwnPersonalTask = permissions.isOwnPersonal;
  const canAssignTask = canAssignTaskOverride ?? permissions.canAssign;
  const canEditTaskMetadata = canAssignTask || canEditOwnPersonalTask;
  const canEditTaskSubtasks = canEditSubtasksOverride ?? permissions.canEditSubtasks;
  const canLogWork = Boolean(task && !task.isPersonal && (permissions.canManage || task.assigneeId === user?.id));

  const [loadedUsers, setLoadedUsers] = useState<UserSummary[]>([]);
  const effectiveUsers = usersList.length > 0 ? usersList : loadedUsers;

  // Draft fields
  const [assigneeId, setAssigneeId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [milestoneId, setMilestoneId] = useState('');
  const [category, setCategory] = useState<TaskCategory>('CORE_PROJECT');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [estimatedHours, setEstimatedHours] = useState<number | ''>('');
  const [actualHours, setActualHours] = useState<number | ''>('');
  const [kpiBonusScore, setKpiBonusScore] = useState<number>(0);
  const [kpiPenaltyScore, setKpiPenaltyScore] = useState<number>(0);
  const [startDate, setStartDate] = useState<string>('');
  const [dueDateTime, setDueDateTime] = useState<string>('');
  const [titleDraft, setTitleDraft] = useState('');
  const [descriptionDraft, setDescriptionDraft] = useState('');

  // Project Edit Mode
  const [isEditingProject, setIsEditingProject] = useState(false);

  // Personal task states
  const [newSubTaskTitle, setNewSubTaskTitle] = useState('');
  const [isSavingPersonalTitle, setIsSavingPersonalTitle] = useState(false);
  const [isSavingPersonalDescription, setIsSavingPersonalDescription] = useState(false);
  const [isAddingPersonalSubTask, setIsAddingPersonalSubTask] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const titleSaveInProgress = useRef(false);
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  // Tabs
  const [activeMainTab, setActiveMainTab] = useState<MainTabId>('overview');

  // Comments
  const [commentText, setCommentText] = useState('');

  // Loading & Action states
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [currentTaskId, setCurrentTaskId] = useState(taskId);

  // Project relations
  const [projectMilestones, setProjectMilestones] = useState<Milestone[]>([]);
  const [projectTasks, setProjectTasks] = useState<Task[]>([]);

  // Checklists & Dependencies
  const [checklists, setChecklists] = useState<TaskChecklist[]>([]);
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [dependedBy, setDependedBy] = useState<TaskDependency[]>([]);

  // Review / QA
  const [rejectReasonText, setRejectReasonText] = useState('');
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [isReviewActionLoading, setIsReviewActionLoading] = useState(false);

  // AI Breakdown Preview
  const [isAiPreviewOpen, setIsAiPreviewOpen] = useState(false);
  const [isAiBreakingDown, setIsAiBreakingDown] = useState(false);
  const [isApplyingAi, setIsApplyingAi] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<SubTaskSuggestion[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);

  // Attachments
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [attachmentPreviewUrls, setAttachmentPreviewUrls] = useState<Record<string, string>>({});
  const attachmentPreviewUrlsRef = useRef(attachmentPreviewUrls);
  attachmentPreviewUrlsRef.current = attachmentPreviewUrls;
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  // Log Work Modal
  const [isLogWorkOpen, setIsLogWorkOpen] = useState(false);
  const [logHours, setLogHours] = useState<number | ''>(2);
  const [logNote, setLogNote] = useState('');
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isLoggingWork, setIsLoggingWork] = useState(false);

  // Audit Trail & Worklogs
  const [activities, setActivities] = useState<TaskActivityItem[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  const [workLogsList, setWorkLogsList] = useState<WorkLog[]>([]);

  const syncDraftsFromTask = useCallback((result: Task) => {
    setAssigneeId(result.assigneeId || '');
    setReviewerId(result.reviewerId || '');
    setMilestoneId(result.milestoneId || '');
    setCategory(result.category || 'CORE_PROJECT');
    setPriority(result.priority || 'MEDIUM');
    setEstimatedHours(result.estimatedHours ?? '');
    setActualHours(result.actualHours ?? '');
    setKpiBonusScore(result.kpiBonusScore ?? 0);
    setKpiPenaltyScore(result.kpiPenaltyScore ?? 0);
    setStartDate(toDateInput(result.startDate));
    setDueDateTime(toLocalDateTimeInput(result.dueDate));
    setTitleDraft(result.title);
    setDescriptionDraft(result.description || '');
  }, []);

  useEffect(() => {
    setCurrentTaskId(taskId);
  }, [taskId]);

  useEffect(() => {
    if (!canAssignTask || usersList.length > 0 || task?.isPersonal) return;
    let active = true;
    apiClient
      .get<UserSummary[]>('/users', { params: { limit: 1000, isActive: true } })
      .then(({ data }) => {
        if (active) setLoadedUsers(Array.isArray(data) ? data : []);
      })
      .catch((error: unknown) => {
        console.error('Không thể tải danh sách người dùng cho chi tiết công việc:', error);
      });
    return () => {
      active = false;
    };
  }, [canAssignTask, task?.isPersonal, usersList.length]);

  // Load task details
  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError(null);
    setActiveMainTab('overview');
    setIsEditingProject(false);
    setShowRejectForm(false);

    taskService
      .getTaskById(currentTaskId)
      .then((result) => {
        if (!active) return;
        setTask(result);
        syncDraftsFromTask(result);
        setWorkLogsList(result.workLogs || []);
        setChecklists(result.checklists || []);
        setDependencies(result.dependencies || []);
        setDependedBy(result.dependedBy || []);

        if (result.projectId && !result.isPersonal) {
          taskService
            .getProjectMilestones(result.projectId)
            .then((mList) => active && setProjectMilestones(mList))
            .catch(() => {});

          taskService
            .getTasksByProject(result.projectId)
            .then((tList) => active && setProjectTasks(tList.filter((t) => t.id !== result.id)))
            .catch(() => {});
        }
      })
      .catch((error: any) => {
        console.error('Không thể tải chi tiết công việc:', error);
        if (active) {
          const msg = error?.response?.data?.message || 'Không thể tải chi tiết công việc.';
          setLoadError(msg);
          toast.error(msg);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentTaskId, syncDraftsFromTask]);

  // Load audit activities when opening activity tab
  useEffect(() => {
    if (activeMainTab === 'activity' && task?.id && !task.isPersonal) {
      let active = true;
      setIsLoadingActivities(true);
      taskService
        .getTaskActivities(task.id)
        .then((items) => {
          if (active) setActivities(items);
        })
        .catch((err) => console.error('Lỗi tải lịch sử công việc:', err))
        .finally(() => {
          if (active) setIsLoadingActivities(false);
        });
      return () => {
        active = false;
      };
    }
  }, [activeMainTab, task?.id, task?.isPersonal]);

  // Attachment previews
  useEffect(() => {
    if (!task?.attachments) return;
    const currentUrls = attachmentPreviewUrlsRef.current;
    let active = true;

    task.attachments.forEach((attachment) => {
      if (attachment.fileType.startsWith('image/') && !currentUrls[attachment.id]) {
        taskService
          .getTaskAttachmentContent(task.id, attachment.id)
          .then((blob) => {
            if (active) {
              const url = URL.createObjectURL(blob);
              setAttachmentPreviewUrls((prev) => ({ ...prev, [attachment.id]: url }));
            }
          })
          .catch(() => {});
      }
    });

    return () => {
      active = false;
    };
  }, [task?.attachments, task?.id]);

  useEffect(() => {
    return () => {
      Object.values(attachmentPreviewUrlsRef.current).forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      });
    };
  }, []);

  // Dirty check for project edit mode
  const isProjectFormDirty = useMemo(() => {
    if (!task || task.isPersonal) return false;
    return (
      titleDraft.trim() !== task.title ||
      descriptionDraft !== (task.description || '') ||
      assigneeId !== (task.assigneeId || '') ||
      reviewerId !== (task.reviewerId || '') ||
      milestoneId !== (task.milestoneId || '') ||
      category !== (task.category || 'CORE_PROJECT') ||
      priority !== (task.priority || 'MEDIUM') ||
      startDate !== toDateInput(task.startDate) ||
      dueDateTime !== toLocalDateTimeInput(task.dueDate) ||
      String(estimatedHours) !== String(task.estimatedHours ?? '')
    );
  }, [
    task,
    titleDraft,
    descriptionDraft,
    assigneeId,
    reviewerId,
    milestoneId,
    category,
    priority,
    startDate,
    dueDateTime,
    estimatedHours,
  ]);

  const handleRequestClose = useCallback(() => {
    if (isEditingProject && isProjectFormDirty) {
      if (!window.confirm('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng cửa sổ này không?')) {
        return;
      }
    }
    onClose();
  }, [isEditingProject, isProjectFormDirty, onClose]);

  // Escape key handler
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isAiPreviewOpen) {
        if (!isApplyingAi) setIsAiPreviewOpen(false);
        return;
      }
      if (isLogWorkOpen) {
        if (!isLoggingWork) setIsLogWorkOpen(false);
        return;
      }
      handleRequestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRequestClose, isAiPreviewOpen, isApplyingAi, isLogWorkOpen, isLoggingWork]);

  // Blocked dependencies check (matches backend checkUnfinishedBlockingDependencies)
  const unfinishedBlockers = useMemo(() => {
    const list: Array<{ id: string; title: string }> = [];
    dependencies.forEach((d) => {
      if (d.type === 'BLOCKED_BY' && d.dependsOnTask && d.dependsOnTask.status !== 'DONE') {
        list.push({ id: d.dependsOnTask.id, title: d.dependsOnTask.title });
      }
    });
    dependedBy.forEach((d) => {
      if (d.type === 'BLOCKS' && d.task && d.task.status !== 'DONE') {
        list.push({ id: d.task.id, title: d.task.title });
      }
    });
    return list;
  }, [dependencies, dependedBy]);

  // Attachments handlers
  const handleAttachmentInput = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!task || !event.target.files?.length) return;
    const files = Array.from(event.target.files);
    setIsUploadingAttachment(true);

    try {
      const newAttachments = await taskService.uploadTaskAttachments(task.id, files);
      setTask({
        ...task,
        attachments: [...(task.attachments || []), ...newAttachments],
      });
      toast.success(`Đã tải lên ${files.length} tệp đính kèm.`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể tải lên tệp đính kèm.');
    } finally {
      setIsUploadingAttachment(false);
      if (attachmentInputRef.current) attachmentInputRef.current.value = '';
    }
  };

  const deleteAttachment = async (attachmentId: string) => {
    if (!task) return;
    if (!window.confirm('Bạn có chắc muốn xóa tệp đính kèm này?')) return;
    setDeletingAttachmentId(attachmentId);
    try {
      await taskService.deleteTaskAttachment(task.id, attachmentId);
      setTask({
        ...task,
        attachments: (task.attachments || []).filter((item) => item.id !== attachmentId),
      });
      if (attachmentPreviewUrls[attachmentId]) {
        URL.revokeObjectURL(attachmentPreviewUrls[attachmentId]);
        setAttachmentPreviewUrls((prev) => {
          const updated = { ...prev };
          delete updated[attachmentId];
          return updated;
        });
      }
      toast.success('Đã xóa tệp đính kèm.');
    } catch {
      toast.error('Không thể xóa tệp đính kèm.');
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const downloadAttachment = async (attachment: { id: string; fileName: string }) => {
    if (!task) return;
    try {
      const blob = await taskService.getTaskAttachmentContent(task.id, attachment.id);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = attachment.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      toast.error('Không thể tải tệp đính kèm.');
    }
  };

  // Save project or personal metadata
  const handleSaveMetadata = async () => {
    if (!task || isSavingMeta) return;
    if (!task.isPersonal && !titleDraft.trim()) {
      toast.error('Tên công việc không được để trống.');
      return;
    }

    const parsedDueDate = dueDateTime ? new Date(dueDateTime) : null;
    if (startDate && parsedDueDate && new Date(startDate) > parsedDueDate) {
      toast.error('Ngày bắt đầu phải nhỏ hơn hoặc bằng hạn hoàn thành.');
      return;
    }

    setIsSavingMeta(true);
    try {
      const metadata: UpdateTaskDto = task.isPersonal
        ? {
            priority,
            startDate: startDate ? new Date(startDate).toISOString() : null,
            dueDate: parsedDueDate ? parsedDueDate.toISOString() : null,
            estimatedHours: estimatedHours !== '' ? Number(estimatedHours) : null,
            actualHours: actualHours !== '' ? Number(actualHours) : null,
          }
        : {
            title: titleDraft.trim(),
            description: descriptionDraft,
            assigneeId: assigneeId || null,
            reviewerId: reviewerId || null,
            milestoneId: milestoneId || null,
            category,
            priority,
            startDate: startDate ? new Date(startDate).toISOString() : null,
            dueDate: parsedDueDate ? parsedDueDate.toISOString() : null,
            estimatedHours: estimatedHours !== '' ? Number(estimatedHours) : null,
            kpiBonusScore: Number(kpiBonusScore) || 0,
            kpiPenaltyScore: Number(kpiPenaltyScore) || 0,
          };

      const updatedTask = await taskService.updateTask(task.id, metadata);
      const normalizedTask = task.isPersonal ? { ...task, ...updatedTask, isPersonal: true } : updatedTask;
      setTask(normalizedTask);
      syncDraftsFromTask(normalizedTask);
      onTaskUpdated(normalizedTask);
      if (task.isPersonal) {
        await queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
      } else {
        setIsEditingProject(false);
      }
      toast.success(task.isPersonal ? 'Đã lưu cập nhật việc cá nhân.' : 'Đã lưu thay đổi công việc.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể lưu thông tin công việc.');
    } finally {
      setIsSavingMeta(false);
    }
  };

  // Personal task helpers
  const savePersonalTaskFields = async (updates: Partial<UpdateTaskDto>): Promise<boolean> => {
    if (!task || !canEditOwnPersonalTask) return false;
    try {
      const updatedTask = await taskService.updateTask(task.id, updates);
      const normalizedTask = { ...task, ...updatedTask, isPersonal: true };
      setTask(normalizedTask);
      onTaskUpdated(normalizedTask);
      await queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
      return true;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể lưu thay đổi việc cá nhân.');
      return false;
    }
  };

  const savePersonalTitle = async () => {
    if (!task || !canEditOwnPersonalTask || titleSaveInProgress.current) return;
    const title = titleDraft.trim();
    if (!title) {
      setTitleDraft(task.title);
      toast.error('Tiêu đề công việc không được để trống.');
      return;
    }
    if (title === task.title) return;
    titleSaveInProgress.current = true;
    setIsSavingPersonalTitle(true);
    const saved = await savePersonalTaskFields({ title });
    if (saved) {
      setTitleDraft(title);
      toast.success('Đã lưu tiêu đề.');
    } else {
      setTitleDraft(task.title);
    }
    titleSaveInProgress.current = false;
    setIsSavingPersonalTitle(false);
  };

  const savePersonalDescription = async () => {
    if (!task || !canEditOwnPersonalTask || isSavingPersonalDescription) return;
    if (descriptionDraft === (task.description || '')) return;
    setIsSavingPersonalDescription(true);
    if (await savePersonalTaskFields({ description: descriptionDraft })) {
      toast.success('Đã lưu mô tả.');
    } else {
      setDescriptionDraft(task.description || '');
    }
    setIsSavingPersonalDescription(false);
  };

  const updatePersonalSubTasks = async (subTasks: NonNullable<Task['subTasks']>) => {
    if (!task) return;
    const updatedTask = { ...task, subTasks };
    setTask(updatedTask);
    onTaskUpdated(updatedTask);
    await queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
  };

  const addPersonalSubTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!task || !canEditOwnPersonalTask || !newSubTaskTitle.trim()) return;
    setIsAddingPersonalSubTask(true);
    try {
      const subTask = await taskService.createSubTask(task.id, newSubTaskTitle.trim());
      await updatePersonalSubTasks([...(task.subTasks || []), subTask]);
      setNewSubTaskTitle('');
      toast.success('Đã thêm việc nhỏ.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể thêm việc nhỏ.');
    } finally {
      setIsAddingPersonalSubTask(false);
    }
  };

  const togglePersonalSubTask = async (subTaskId: string, isCompleted: boolean) => {
    if (!task || !canEditOwnPersonalTask) return;
    try {
      const updatedSubTask = await taskService.updateSubTask(task.id, subTaskId, isCompleted);
      await updatePersonalSubTasks((task.subTasks || []).map((item) => (item.id === subTaskId ? updatedSubTask : item)));
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể cập nhật việc nhỏ.');
    }
  };

  const deletePersonalSubTask = async (subTaskId: string) => {
    if (!task || !canEditOwnPersonalTask) return;
    try {
      await taskService.deleteSubTask(task.id, subTaskId);
      await updatePersonalSubTasks((task.subTasks || []).filter((item) => item.id !== subTaskId));
      toast.success('Đã xóa việc nhỏ.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể xóa việc nhỏ.');
    }
  };

  const deletePersonalTask = async () => {
    if (!task || !canEditOwnPersonalTask) return;
    if (!window.confirm('Bạn có chắc muốn xóa việc cá nhân này?')) return;
    try {
      await taskService.deleteTask(task.id);
      toast.success('Đã xóa việc cá nhân.');
      await queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể xóa việc cá nhân.');
    }
  };

  const handleDeleteProjectTask = async () => {
    if (!task || !permissions.canManage) return;
    if (!window.confirm(`Bạn có chắc muốn xóa công việc "${task.title}"? Thao tác này không thể hoàn tác.`)) return;
    try {
      await taskService.deleteTask(task.id);
      toast.success('Đã xóa công việc.');
      onTaskDeleted?.(task.id);
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể xóa công việc.');
    }
  };

  // Log work
  const handleLogWorkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!task || isLoggingWork) return;
    const hours = Number(logHours);
    if (!hours || hours <= 0) {
      toast.error('Vui lòng nhập số giờ làm việc hợp lệ lớn hơn 0.');
      return;
    }

    setIsLoggingWork(true);
    try {
      const res = await taskService.logWork(task.id, {
        hours,
        description: logNote,
        loggedDate: logDate,
      });

      const updated = res.data.task;
      setTask({
        ...task,
        actualHours: res.data.actualHours,
        workLogs: updated.workLogs || [res.data.workLog, ...workLogsList],
      });
      setWorkLogsList(updated.workLogs || [res.data.workLog, ...workLogsList]);
      onTaskUpdated(updated);

      toast.success(res.message || 'Đã ghi nhận giờ làm.');
      setIsLogWorkOpen(false);
      setLogNote('');
      setLogHours(2);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể ghi nhận giờ làm.');
    } finally {
      setIsLoggingWork(false);
    }
  };

  // Comments
  const addComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = commentText.trim();
    if (!content || !task || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const comment = await taskService.addComment(task.id, content);
      setTask({ ...task, comments: [...(task.comments || []), comment] });
      setCommentText('');
      toast.success('Đã thêm bình luận.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể thêm bình luận.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // WBS Subtasks
  const handleCreateWbsSubtask = async (payload: {
    title: string;
    assigneeId?: string;
    dueDate?: string;
    estimatedHours?: number;
  }): Promise<boolean> => {
    if (!task) return false;
    try {
      const newSubtask = await taskService.createWbsSubtask({
        parentId: task.id,
        projectId: task.projectId,
        ...payload,
      });
      const updatedSubtasks = [...(task.subtasks || []), newSubtask];
      const updatedTask = { ...task, isParent: true, subtasks: updatedSubtasks };
      setTask(updatedTask);
      onTaskUpdated(updatedTask);
      toast.success('Đã thêm công việc con.');
      return true;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể tạo công việc con.');
      return false;
    }
  };

  const handleDeleteWbsSubtask = async (subtaskId: string) => {
    if (!task) return;
    if (!window.confirm('Bạn có chắc muốn xóa công việc con này?')) return;
    try {
      await taskService.deleteTask(subtaskId);
      const updatedSubtasks = (task.subtasks || []).filter((s) => s.id !== subtaskId);
      const updatedTask = {
        ...task,
        subtasks: updatedSubtasks,
        isParent: updatedSubtasks.length > 0,
      };
      setTask(updatedTask);
      onTaskUpdated(updatedTask);
      toast.success('Đã xóa công việc con.');
    } catch {
      toast.error('Không thể xóa công việc con.');
    }
  };

  // AI Breakdown Preview & Apply (no auto-mutation without user action)
  const handleOpenAiBreakdown = async () => {
    if (!task || isAiBreakingDown) return;
    setIsAiPreviewOpen(true);
    setIsAiBreakingDown(true);
    setAiError(null);
    setAiSuggestions([]);
    try {
      const suggestions = await aiService.breakdownTask(task.title, task.description || '', task.projectId);
      setAiSuggestions(suggestions);
    } catch (err: any) {
      setAiError(err?.response?.data?.message || 'Không thể lấy gợi ý từ AI lúc này.');
    } finally {
      setIsAiBreakingDown(false);
    }
  };

  const handleApplyAiSuggestions = async (selected: SubTaskSuggestion[]) => {
    if (!task || selected.length === 0) return;
    setIsApplyingAi(true);
    try {
      const created: Task[] = [];
      for (const item of selected) {
        const sub = await taskService.createWbsSubtask({
          parentId: task.id,
          projectId: task.projectId,
          title: item.title,
          estimatedHours: item.estimatedHours || undefined,
        });
        created.push(sub);
      }
      const updatedSubtasks = [...(task.subtasks || []), ...created];
      const updatedTask = { ...task, isParent: true, subtasks: updatedSubtasks };
      setTask(updatedTask);
      onTaskUpdated(updatedTask);
      setIsAiPreviewOpen(false);
      setActiveMainTab('checklist');
      toast.success(`Đã tạo ${created.length} công việc con từ gợi ý AI.`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể áp dụng gợi ý AI.');
    } finally {
      setIsApplyingAi(false);
    }
  };

  // Status & Review handlers
  const handlePersonalStatusToggle = async () => {
    if (!task || !canEditOwnPersonalTask) return;
    const status: TaskStatus = task.status === 'DONE' ? 'TODO' : 'DONE';
    setIsSubmitting(true);
    try {
      const updated = await taskService.updateTaskStatus(task.id, { status });
      const personalTask = { ...task, ...updated, isPersonal: true };
      setTask(personalTask);
      onTaskUpdated(personalTask);
      await queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
      toast.success(status === 'DONE' ? 'Đã đánh dấu hoàn thành.' : 'Đã mở lại công việc.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể cập nhật trạng thái công việc.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTaskStatusChange = async (status: TaskStatus) => {
    if (!task || !permissions.canChangeStatus || status === task.status || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const updated = await taskService.updateTaskStatus(task.id, { status });
      const updatedTask = { ...task, ...updated };
      setTask(updatedTask);
      onTaskUpdated(updatedTask);
      const statusLabel = TASK_STATUS_MAP[status]?.label || status;
      toast.success(`Đã chuyển trạng thái sang "${statusLabel}".`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Không thể cập nhật trạng thái công việc.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApproveReview = async () => {
    if (!task || isReviewActionLoading) return;
    setIsReviewActionLoading(true);
    try {
      const updated = await taskService.approveTaskReview(task.id);
      const merged = { ...task, ...updated };
      setTask(merged);
      onTaskUpdated(merged);
      toast.success('Đã phê duyệt nghiệm thu công việc sang Hoàn thành.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể phê duyệt công việc.');
    } finally {
      setIsReviewActionLoading(false);
    }
  };

  const handleRejectReview = async () => {
    if (!task || isReviewActionLoading) return;
    if (!rejectReasonText.trim()) {
      toast.error('Vui lòng nhập lý do từ chối để người thực hiện chỉnh sửa.');
      return;
    }
    setIsReviewActionLoading(true);
    try {
      const updated = await taskService.rejectTaskReview(task.id, rejectReasonText.trim());
      const merged = { ...task, ...updated };
      setTask(merged);
      setShowRejectForm(false);
      setRejectReasonText('');
      onTaskUpdated(merged);
      toast.success('Đã trả công việc về trạng thái Đang thực hiện.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể từ chối công việc.');
    } finally {
      setIsReviewActionLoading(false);
    }
  };

  // Checklists
  const handleToggleChecklist = async (checklistId: string) => {
    try {
      const updatedItem = await taskService.toggleTaskChecklist(checklistId);
      setChecklists((prev) => prev.map((c) => (c.id === checklistId ? updatedItem : c)));
    } catch {
      toast.error('Không thể cập nhật tiêu chí nghiệm thu.');
    }
  };

  const handleAddChecklist = async (content: string, isRequired: boolean): Promise<boolean> => {
    if (!task) return false;
    try {
      const created = await taskService.createTaskChecklist(task.id, content, isRequired);
      setChecklists((prev) => [...prev, created]);
      toast.success('Đã thêm tiêu chí nghiệm thu.');
      return true;
    } catch {
      toast.error('Không thể thêm tiêu chí nghiệm thu.');
      return false;
    }
  };

  const handleDeleteChecklist = async (checklistId: string) => {
    try {
      await taskService.deleteTaskChecklist(checklistId);
      setChecklists((prev) => prev.filter((c) => c.id !== checklistId));
      toast.success('Đã xóa tiêu chí nghiệm thu.');
    } catch {
      toast.error('Không thể xóa tiêu chí nghiệm thu.');
    }
  };

  // Dependencies
  const handleAddDependency = async (dependsOnTaskId: string, type: DependencyType): Promise<boolean> => {
    if (!task) return false;
    try {
      await taskService.createTaskDependency(task.id, dependsOnTaskId, type);
      const res = await taskService.getTaskDependencies(task.id);
      setDependencies(res.dependencies || []);
      setDependedBy(res.dependedBy || []);
      toast.success('Đã thêm liên kết phụ thuộc.');
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể thêm liên kết phụ thuộc.');
      return false;
    }
  };

  const handleDeleteDependency = async (dependencyId: string) => {
    try {
      await taskService.deleteTaskDependency(dependencyId);
      setDependencies((prev) => prev.filter((d) => d.id !== dependencyId));
      setDependedBy((prev) => prev.filter((d) => d.id !== dependencyId));
      toast.success('Đã gỡ liên kết phụ thuộc.');
    } catch {
      toast.error('Không thể gỡ liên kết.');
    }
  };

  const wbsSubtasks = task?.subtasks || [];
  const doneWbsCount = wbsSubtasks.filter((s) => s.status === 'DONE').length;
  const completedChecklistsCount = checklists.filter((c) => c.isCompleted).length;
  const isReviewerOrManager = permissions.canManage || Boolean(task?.reviewerId && task.reviewerId === user?.id);
  const isTaskInReview = task?.status === 'REVIEW';
  const totalDepCount = dependencies.length + dependedBy.length;

  const statusMeta = task ? TASK_STATUS_MAP[task.status] || TASK_STATUS_MAP.TODO : TASK_STATUS_MAP.TODO;
  const priorityMeta = task ? TASK_PRIORITY_MAP[task.priority] || TASK_PRIORITY_MAP.MEDIUM : TASK_PRIORITY_MAP.MEDIUM;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-details-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleRequestClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 backdrop-blur-sm"
    >
      <div className="relative flex h-[94vh] max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:h-[88vh]">
        {/* HEADER */}
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="min-w-0 flex-1 space-y-2">
            {/* Status, Priority & Tags */}
            <div className="flex flex-wrap items-center gap-2">
              {task?.isPersonal || !permissions.canChangeStatus ? (
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}>
                  {task?.isPersonal ? personalStatusLabels[task.status] : statusMeta.label}
                </span>
              ) : (
                <select
                  aria-label="Trạng thái công việc"
                  value={task?.status || 'TODO'}
                  onChange={(e) => void handleTaskStatusChange(e.target.value as TaskStatus)}
                  disabled={isSubmitting}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {TASK_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {task && !task.isPersonal && (
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${priorityMeta.badgeClass}`}>
                  Ưu tiên: {priorityMeta.label}
                </span>
              )}

              {task && !task.isPersonal && task.dueDate && (
                <CountdownBadge
                  dueDate={task.dueDate}
                  isDone={task.status === 'DONE'}
                  completedAt={task.completedAt}
                />
              )}

              {task && !task.isPersonal && unfinishedBlockers.length > 0 && task.status !== 'DONE' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                  <Lock className="h-3 w-3" />
                  Đang bị chặn ({unfinishedBlockers.length})
                </span>
              )}

              {task?.milestone && (
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                  <Flag className="h-3 w-3" />
                  Mốc: {task.milestone.title}
                </span>
              )}

              {task?.completedAt && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Hoàn thành: {formatDateTime(task.completedAt)}
                </span>
              )}
            </div>

            {/* Title */}
            <h2 id="task-details-title" className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              {task?.isPersonal && canEditOwnPersonalTask ? (
                <input
                  ref={titleInputRef}
                  aria-label="Tiêu đề việc cá nhân"
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={() => void savePersonalTitle()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      titleInputRef.current?.blur();
                    }
                  }}
                  disabled={isSavingPersonalTitle}
                  className="w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xl font-semibold outline-none hover:border-slate-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:hover:border-slate-700"
                />
              ) : isEditingProject && canEditTaskMetadata ? (
                <input
                  type="text"
                  aria-label="Tên công việc"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-base font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-indigo-700 dark:bg-slate-800 dark:text-white"
                />
              ) : (
                task?.title || 'Đang tải công việc...'
              )}
            </h2>

            {/* Parent breadcrumb & Project meta */}
            {task?.parentTask && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                  <FolderTree className="h-3.5 w-3.5" />
                  Thuộc công việc cha: <strong>{task.parentTask.title}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentTaskId(task.parentTask!.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-300"
                >
                  <ExternalLink className="h-3 w-3" />
                  Mở việc cha
                </button>
              </div>
            )}

            {task?.project && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                {!task.isPersonal ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <Briefcase className="h-3.5 w-3.5 text-slate-400" />
                      Dự án: <strong className="text-slate-700 dark:text-slate-200">{task.project.name}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Hạn hoàn thành:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {task.dueDate ? formatDateTime(task.dueDate) : 'Chưa đặt'}
                      </strong>
                    </span>
                  </>
                ) : (
                  'Việc cá nhân'
                )}
              </p>
            )}
          </div>

          {/* Header Actions */}
          <div className="flex shrink-0 items-center gap-2">
            {task?.isPersonal && (
              <>
                <CountdownBadge
                  dueDate={task.dueDate}
                  isDone={task.status === 'DONE'}
                  completedAt={task.completedAt}
                />
                {canEditOwnPersonalTask && (
                  <button
                    type="button"
                    aria-label={task.status === 'DONE' ? 'Mở lại' : 'Đánh dấu hoàn thành'}
                    onClick={handlePersonalStatusToggle}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {task.status === 'DONE' ? <RotateCcw className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    <span className="hidden sm:inline">{task.status === 'DONE' ? 'Mở lại' : 'Hoàn thành'}</span>
                  </button>
                )}
              </>
            )}

            {task && !task.isPersonal && canEditTaskSubtasks && task.status !== 'DONE' && (
              <button
                type="button"
                onClick={() => void handleOpenAiBreakdown()}
                disabled={isAiBreakingDown}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-800 dark:text-indigo-300"
              >
                {isAiBreakingDown ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">Gợi ý việc con bằng AI</span>
                <span className="sm:hidden">AI</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRequestClose}
              aria-label="Đóng chi tiết"
              className="rounded-2xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* BODY */}
        {isLoading ? (
          <div className="flex min-h-72 flex-1 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
          </div>
        ) : !task ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-3">
            <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
              {loadError || 'Không tải được công việc này.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              Đóng cửa sổ
            </button>
          </div>
        ) : task.isPersonal ? (
          /* PERSONAL TASK VIEW (preserved for existing personal task UX & tests) */
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
            <div className="mx-auto max-w-3xl space-y-4 pb-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">Thông tin</h3>
                  <button
                    type="button"
                    onClick={() => void handleSaveMetadata()}
                    disabled={!canEditOwnPersonalTask || isSavingMeta}
                    className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSavingMeta ? 'Đang lưu…' : 'Lưu'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    Hạn (ngày và giờ)
                    <input
                      type="datetime-local"
                      aria-label="Hạn chót"
                      value={dueDateTime}
                      onChange={(event) => setDueDateTime(event.target.value)}
                      disabled={!canEditOwnPersonalTask}
                      className="w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    Ngày bắt đầu
                    <input
                      type="date"
                      aria-label="Ngày bắt đầu"
                      value={startDate}
                      onChange={(event) => setStartDate(event.target.value)}
                      disabled={!canEditOwnPersonalTask}
                      className="w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-sm text-slate-600 dark:text-slate-300 sm:col-span-2">
                    Mức ưu tiên
                    <select
                      aria-label="Mức ưu tiên"
                      value={priority}
                      onChange={(event) => setPriority(event.target.value as TaskPriority)}
                      disabled={!canEditOwnPersonalTask}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="LOW">Thấp</option>
                      <option value="MEDIUM">Trung bình</option>
                      <option value="HIGH">Cao</option>
                      <option value="URGENT">Khẩn cấp</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">Mô tả</h3>
                  {canEditOwnPersonalTask && (
                    <button
                      type="button"
                      onClick={() => void savePersonalDescription()}
                      disabled={isSavingPersonalDescription}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {isSavingPersonalDescription ? 'Đang lưu…' : 'Lưu mô tả'}
                    </button>
                  )}
                </div>
                <textarea
                  aria-label="Mô tả việc cá nhân"
                  value={descriptionDraft}
                  onChange={(event) => setDescriptionDraft(event.target.value)}
                  disabled={!canEditOwnPersonalTask}
                  rows={4}
                  placeholder="Thêm mô tả cho việc này…"
                  className="w-full resize-y rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-70 dark:border-slate-700 dark:text-slate-200"
                />
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">Việc nhỏ cần làm</h3>
                  <span className="text-sm font-medium text-slate-500">
                    {(task.subTasks || []).filter((item) => item.isCompleted).length}/{task.subTasks?.length || 0}
                  </span>
                </div>
                {(() => {
                  const items = task.subTasks || [];
                  const doneCount = items.filter((item) => item.isCompleted).length;
                  const progress = items.length ? Math.round((doneCount / items.length) * 100) : 0;
                  return (
                    <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${progress}%` }} />
                    </div>
                  );
                })()}
                <div className="space-y-2">
                  {(task.subTasks || []).map((item) => (
                    <div key={item.id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                      <input
                        type="checkbox"
                        aria-label={`Hoàn thành ${item.title}`}
                        checked={item.isCompleted}
                        onChange={(event) => void togglePersonalSubTask(item.id, event.target.checked)}
                        disabled={!canEditOwnPersonalTask}
                        className="h-4 w-4 accent-indigo-600"
                      />
                      <span className={`min-w-0 flex-1 break-words text-sm ${item.isCompleted ? 'text-slate-400 line-through' : 'text-slate-700 dark:text-slate-200'}`}>
                        {item.title}
                      </span>
                      {canEditOwnPersonalTask && (
                        <button
                          type="button"
                          aria-label={`Xóa ${item.title}`}
                          onClick={() => void deletePersonalSubTask(item.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  {(!task.subTasks || task.subTasks.length === 0) && (
                    <p className="py-2 text-sm text-slate-400">Chưa có việc nhỏ nào.</p>
                  )}
                </div>
                {canEditOwnPersonalTask && (
                  <form onSubmit={addPersonalSubTask} className="mt-3 flex gap-2">
                    <input
                      aria-label="Tên việc nhỏ"
                      value={newSubTaskTitle}
                      onChange={(event) => setNewSubTaskTitle(event.target.value)}
                      placeholder="Thêm việc nhỏ…"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
                    />
                    <button
                      type="submit"
                      disabled={isAddingPersonalSubTask || !newSubTaskTitle.trim()}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      Thêm
                    </button>
                  </form>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">Thời gian</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    Giờ ước tính
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      aria-label="Giờ ước tính"
                      value={estimatedHours}
                      onChange={(event) => setEstimatedHours(event.target.value === '' ? '' : Number(event.target.value))}
                      disabled={!canEditOwnPersonalTask}
                      className="w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    Giờ thực tế
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      aria-label="Giờ thực tế"
                      value={actualHours}
                      onChange={(event) => setActualHours(event.target.value === '' ? '' : Number(event.target.value))}
                      disabled={!canEditOwnPersonalTask}
                      className="w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-white"
                    />
                  </label>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">Tệp đính kèm</h3>
                  {canEditOwnPersonalTask && (
                    <button
                      type="button"
                      onClick={() => attachmentInputRef.current?.click()}
                      disabled={isUploadingAttachment}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {isUploadingAttachment ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                      Tải tệp lên
                    </button>
                  )}
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    aria-label="Chọn tệp đính kèm"
                    onChange={(event) => void handleAttachmentInput(event)}
                  />
                </div>
                <div className="space-y-2">
                  {(task.attachments || []).map((attachment) => (
                    <div key={attachment.id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                      <Paperclip className="h-4 w-4 shrink-0 text-slate-400" />
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-200">{attachment.fileName}</span>
                      <button
                        type="button"
                        aria-label={`Tải xuống ${attachment.fileName}`}
                        onClick={() => void downloadAttachment(attachment)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-white dark:hover:bg-slate-700"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      {canEditOwnPersonalTask && (
                        <button
                          type="button"
                          aria-label={`Xóa tệp ${attachment.fileName}`}
                          onClick={() => void deleteAttachment(attachment.id)}
                          disabled={deletingAttachmentId === attachment.id}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/40"
                        >
                          {deletingAttachmentId === attachment.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                  ))}
                  {(!task.attachments || task.attachments.length === 0) && (
                    <p className="py-2 text-sm text-slate-400">Chưa có tệp đính kèm.</p>
                  )}
                </div>
              </section>

              <section className="flex min-h-64 flex-col rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
                  Ghi chú ({task.comments?.length || 0})
                </h3>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
                  {(task.comments || []).map((comment) => (
                    <article key={comment.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
                      <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{comment.author?.name || 'Thành viên'}</span>
                        <time>{formatPersonalDateTime(comment.createdAt)}</time>
                      </div>
                      <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">{comment.content}</p>
                    </article>
                  ))}
                  {(!task.comments || task.comments.length === 0) && (
                    <p className="py-6 text-center text-sm text-slate-400">Chưa có ghi chú nào.</p>
                  )}
                </div>
                <form onSubmit={addComment} className="mt-3 flex gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    placeholder="Viết ghi chú…"
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting || !commentText.trim()}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Gửi
                  </button>
                </form>
              </section>

              <footer className="flex flex-col gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500">
                  Tạo lúc {formatPersonalDateTime(task.createdAt)}
                  {task.completedAt ? ` · Hoàn thành lúc ${formatPersonalDateTime(task.completedAt)}` : ''}
                </p>
                {canEditOwnPersonalTask && (
                  <button
                    type="button"
                    onClick={() => void deletePersonalTask()}
                    className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/70 dark:text-rose-300 dark:hover:bg-rose-950/40 sm:self-auto"
                  >
                    <Trash2 className="h-4 w-4" />
                    Xóa việc
                  </button>
                )}
              </footer>
            </div>
          </div>
        ) : (
          /* PROJECT TASK VIEW */
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* VÙNG NỘI DUNG CHÍNH (8 CỘT): MỌI TAB HIỂN THỊ TẠI ĐÂY */}
              <div className="lg:col-span-8 space-y-4 min-w-0">
                <nav
                  aria-label="Các mục chi tiết công việc"
                  className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800"
                >
                  {(
                    [
                      { id: 'overview', label: 'Tổng quan' },
                      {
                        id: 'checklist',
                        label: `Việc cần làm (${completedChecklistsCount + doneWbsCount}/${checklists.length + wbsSubtasks.length})`,
                      },
                      { id: 'dependencies', label: `Phụ thuộc (${totalDepCount})` },
                      { id: 'comments', label: `Trao đổi (${task.comments?.length || 0})` },
                      { id: 'activity', label: `Nhật ký (${workLogsList.length})` },
                      ...(permissions.canManage ? [{ id: 'advanced' as const, label: 'Nâng cao' }] : []),
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveMainTab(tab.id)}
                      className={`shrink-0 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                        activeMainTab === tab.id
                          ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                          : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </nav>

                {/* TAB: TỔNG QUAN */}
                {activeMainTab === 'overview' && (
                  <div className="space-y-4">
                    {/* Cảnh báo bị chặn */}
                    {unfinishedBlockers.length > 0 && task.status !== 'DONE' && (
                      <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                          <div>
                            <p className="font-semibold">
                              Đang bị chặn bởi: {unfinishedBlockers.map((b) => b.title).join(', ')}
                            </p>
                            <p className="mt-0.5 text-rose-700/90 dark:text-rose-300/90">
                              Cần hoàn thành công việc tiền đề trước khi chuyển sang Đang thực hiện hoặc Hoàn thành.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveMainTab('dependencies')}
                          className="shrink-0 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                        >
                          Xem phụ thuộc
                        </button>
                      </div>
                    )}

                    {/* Hộp phê duyệt Reviewer / QA */}
                    {(isTaskInReview || Boolean(task.rejectReason)) && isReviewerOrManager && (
                      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/60 dark:bg-amber-950/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                            <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                              Nghiệm thu công việc
                            </h3>
                          </div>
                          {task.reviewer && (
                            <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                              Người duyệt: {task.reviewer.name}
                            </span>
                          )}
                        </div>

                        {task.rejectReason && (
                          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                            <div>
                              <strong className="font-semibold">Lý do trả về gần nhất:</strong>
                              <p className="mt-0.5">{task.rejectReason}</p>
                            </div>
                          </div>
                        )}

                        {permissions.canReview && (
                          <div className="space-y-2.5 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleApproveReview}
                                disabled={isReviewActionLoading}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {isReviewActionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                Phê duyệt hoàn thành
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowRejectForm((prev) => !prev)}
                                disabled={isReviewActionLoading}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                              >
                                <X className="h-3.5 w-3.5" />
                                Trả về sửa lại
                              </button>
                            </div>

                            {showRejectForm && (
                              <div className="space-y-2 rounded-xl border border-rose-200 bg-white p-3 dark:border-rose-900 dark:bg-slate-900">
                                <label className="block text-xs font-semibold text-rose-700 dark:text-rose-300">
                                  Lý do trả về sửa lại
                                </label>
                                <textarea
                                  value={rejectReasonText}
                                  onChange={(e) => setRejectReasonText(e.target.value)}
                                  placeholder="Mô tả nội dung cần chỉnh sửa..."
                                  rows={2}
                                  className="w-full rounded-xl border border-slate-200 bg-transparent p-2 text-xs outline-none focus:ring-2 focus:ring-rose-500 dark:border-slate-700"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setShowRejectForm(false)}
                                    className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    Hủy
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleRejectReview}
                                    disabled={isReviewActionLoading || !rejectReasonText.trim()}
                                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                  >
                                    Xác nhận trả về
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </section>
                    )}

                    {/* Thẻ tóm tắt tiến độ */}
                    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <button
                        type="button"
                        onClick={() => setActiveMainTab('checklist')}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900/60"
                      >
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tiêu chí nghiệm thu</p>
                        {checklists.length === 0 ? (
                          <>
                            <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                              Chưa có tiêu chí
                            </p>
                            {canEditTaskSubtasks && task.status !== 'DONE' && (
                              <p className="mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                + Thêm tiêu chí
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                            {completedChecklistsCount}/{checklists.length} hoàn thành
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMainTab('checklist')}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900/60"
                      >
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Công việc con</p>
                        {wbsSubtasks.length === 0 ? (
                          <>
                            <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                              Chưa có công việc con
                            </p>
                            {canEditTaskSubtasks && task.status !== 'DONE' && (
                              <p className="mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                + Thêm việc con
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                            {doneWbsCount}/{wbsSubtasks.length} hoàn thành
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMainTab('activity')}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900/60"
                      >
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Thời gian làm việc</p>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                          Thực tế: {formatHoursLabel(task.actualHours, '0 giờ')}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Ước lượng: {formatHoursLabel(task.estimatedHours, 'Chưa đặt')}
                        </p>
                      </button>
                    </section>

                    {/* Mô tả công việc */}
                    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Mô tả công việc
                        </h3>
                        {canEditTaskMetadata && !isEditingProject && (
                          <button
                            type="button"
                            onClick={() => setIsEditingProject(true)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            {task.description ? 'Chỉnh sửa' : 'Thêm mô tả'}
                          </button>
                        )}
                      </div>

                      {isEditingProject && canEditTaskMetadata ? (
                        <textarea
                          aria-label="Mô tả công việc"
                          value={descriptionDraft}
                          onChange={(e) => setDescriptionDraft(e.target.value)}
                          rows={4}
                          placeholder="Nhập mô tả chi tiết cho công việc..."
                          className="w-full resize-y rounded-xl border border-indigo-300 bg-white p-3 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-indigo-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      ) : task.description ? (
                        <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                          {task.description}
                        </p>
                      ) : (
                        <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center dark:border-slate-700">
                          <p className="text-xs text-slate-400">Chưa có mô tả cho công việc này.</p>
                        </div>
                      )}
                    </section>

                    {/* Tệp đính kèm */}
                    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                          <Paperclip className="h-4 w-4 text-indigo-500" />
                          Tệp đính kèm ({task.attachments?.length || 0})
                        </span>
                        {(canEditTaskMetadata || canEditTaskSubtasks) && (
                          <button
                            type="button"
                            onClick={() => attachmentInputRef.current?.click()}
                            disabled={isUploadingAttachment}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {isUploadingAttachment ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                            Tải tệp lên
                          </button>
                        )}
                        <input
                          ref={attachmentInputRef}
                          type="file"
                          multiple
                          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                          onChange={(e) => void handleAttachmentInput(e)}
                          className="hidden"
                          aria-label="Chọn tệp đính kèm"
                        />
                      </div>

                      {(task.attachments || []).length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-700 space-y-2">
                          <p className="text-xs text-slate-400">Chưa có tệp đính kèm nào.</p>
                          {(canEditTaskMetadata || canEditTaskSubtasks) && (
                            <button
                              type="button"
                              onClick={() => attachmentInputRef.current?.click()}
                              disabled={isUploadingAttachment}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                            >
                              <UploadCloud className="h-3.5 w-3.5" />
                              Tải tệp lên
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {(task.attachments || []).map((attachment) => {
                            const previewUrl = attachmentPreviewUrls[attachment.id];
                            return (
                              <div
                                key={attachment.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {previewUrl ? (
                                    <img
                                      src={previewUrl}
                                      alt={attachment.fileName}
                                      className="h-10 w-10 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                                    />
                                  ) : (
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500 dark:bg-indigo-950/60">
                                      <FileText className="h-4 w-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                                      {attachment.fileName}
                                    </p>
                                    {attachment.fileSize > 0 && (
                                      <p className="text-[11px] text-slate-400">
                                        {formatFileSize(attachment.fileSize)}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => void downloadAttachment(attachment)}
                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-indigo-600 dark:hover:bg-slate-700"
                                    title="Tải xuống"
                                    aria-label={`Tải xuống ${attachment.fileName}`}
                                  >
                                    <Download className="h-4 w-4" />
                                  </button>
                                  {(canEditTaskMetadata || canEditTaskSubtasks) && (
                                    <button
                                      type="button"
                                      onClick={() => void deleteAttachment(attachment.id)}
                                      disabled={deletingAttachmentId === attachment.id}
                                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/40"
                                      title="Xóa tệp"
                                      aria-label={`Xóa tệp ${attachment.fileName}`}
                                    >
                                      {deletingAttachmentId === attachment.id ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <Trash2 className="h-4 w-4" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* TAB: VIỆC CẦN LÀM */}
                {activeMainTab === 'checklist' && (
                  <TaskChecklistsAndSubtasksTab
                    task={task}
                    checklists={checklists}
                    wbsSubtasks={wbsSubtasks}
                    effectiveUsers={effectiveUsers}
                    canAssignTask={canAssignTask}
                    canEditSubtasks={canEditTaskSubtasks}
                    onToggleChecklist={handleToggleChecklist}
                    onAddChecklist={handleAddChecklist}
                    onDeleteChecklist={handleDeleteChecklist}
                    onCreateWbsSubtask={handleCreateWbsSubtask}
                    onDeleteWbsSubtask={handleDeleteWbsSubtask}
                    onOpenTask={(id) => setCurrentTaskId(id)}
                    onRequestAiBreakdown={() => void handleOpenAiBreakdown()}
                    isAiLoading={isAiBreakingDown}
                  />
                )}

                {/* TAB: PHỤ THUỘC */}
                {activeMainTab === 'dependencies' && (
                  <TaskDependenciesTab
                    task={task}
                    dependencies={dependencies}
                    dependedBy={dependedBy}
                    projectTasks={projectTasks}
                    canAssignTask={canAssignTask}
                    onAddDependency={handleAddDependency}
                    onDeleteDependency={handleDeleteDependency}
                    onOpenTask={(id) => setCurrentTaskId(id)}
                  />
                )}

                {/* TAB: TRAO ĐỔI */}
                {activeMainTab === 'comments' && (
                  <TaskCommentsTab
                    comments={task.comments || []}
                    commentText={commentText}
                    isSubmitting={isSubmitting}
                    onCommentTextChange={setCommentText}
                    onSubmitComment={addComment}
                  />
                )}

                {/* TAB: NHẬT KÝ */}
                {activeMainTab === 'activity' && (
                  <TaskActivityAndWorklogTab
                    estimatedHours={task.estimatedHours}
                    actualHours={task.actualHours}
                    workLogs={workLogsList}
                    activities={activities}
                    isLoadingActivities={isLoadingActivities}
                    canLogWork={canLogWork}
                    onOpenLogWork={() => setIsLogWorkOpen(true)}
                  />
                )}

                {/* TAB: NÂNG CAO (CHỈ HIỆN VỚI QUẢN LÝ) */}
                {activeMainTab === 'advanced' && permissions.canManage && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sliders className="h-4 w-4 text-indigo-500" />
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Cấu hình quản trị & phân công
                        </h3>
                      </div>
                      {isProjectFormDirty && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => syncDraftsFromTask(task)}
                            disabled={isSavingMeta}
                            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            Hoàn tác
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveMetadata()}
                            disabled={isSavingMeta}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                          >
                            {isSavingMeta && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Lưu thay đổi
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Mốc dự án
                        </label>
                        <select
                          value={milestoneId}
                          onChange={(e) => setMilestoneId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="">Chưa gắn mốc dự án</option>
                          {projectMilestones.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Người nghiệm thu / duyệt
                        </label>
                        <select
                          value={reviewerId}
                          onChange={(e) => setReviewerId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="">Chưa chỉ định người duyệt</option>
                          {effectiveUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Người thực hiện
                        </label>
                        <select
                          value={assigneeId}
                          onChange={(e) => setAssigneeId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="">Chưa giao người thực hiện</option>
                          {effectiveUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                        <div className="mt-2.5">
                          <AssigneeSuggestionBox
                            projectId={task.projectId}
                            category={category}
                            priority={priority}
                            dueDate={task.dueDate || undefined}
                            estimatedHours={estimatedHours}
                            selectedAssigneeId={assigneeId}
                            onSelectAssignee={setAssigneeId}
                            enabled={canAssignTask && Boolean(task.projectId)}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Nhóm định mức công việc
                        </label>
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value as TaskCategory)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="CORE_PROJECT">Dự án cốt lõi (hệ số 1:3)</option>
                          <option value="RD">Nghiên cứu & Phát triển (trần 500h)</option>
                          <option value="OPERATIONS">Vận hành (chuẩn 660h)</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Giờ ước lượng
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={estimatedHours}
                          onChange={(e) => setEstimatedHours(e.target.value !== '' ? Number(e.target.value) : '')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                      <p className="text-xs text-slate-500">
                        Xóa công việc sẽ gỡ toàn bộ dữ liệu liên quan khỏi bảng Kanban.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProjectTask()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa công việc
                      </button>
                    </div>
                  </section>
                )}
              </div>

              {/* CỘT THÔNG TIN BÊN CẠNH (4 CỘT) */}
              <aside className="lg:col-span-4 space-y-4">
                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Thông tin cơ bản
                    </h3>
                    {canEditTaskMetadata ? (
                      !isEditingProject ? (
                        <button
                          type="button"
                          onClick={() => setIsEditingProject(true)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3 w-3" />
                          Chỉnh sửa
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              syncDraftsFromTask(task);
                              setIsEditingProject(false);
                            }}
                            disabled={isSavingMeta}
                            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            Hủy
                          </button>
                          {isProjectFormDirty && (
                            <button
                              type="button"
                              onClick={() => void handleSaveMetadata()}
                              disabled={isSavingMeta}
                              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {isSavingMeta ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                              Lưu thay đổi
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Chế độ chỉ xem
                      </span>
                    )}
                  </div>

                  {isEditingProject && canEditTaskMetadata ? (
                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                          Người thực hiện
                        </label>
                        <select
                          aria-label="Người thực hiện"
                          value={assigneeId}
                          onChange={(e) => setAssigneeId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                        >
                          <option value="">Chưa giao</option>
                          {effectiveUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                          Người duyệt
                        </label>
                        <select
                          aria-label="Người duyệt"
                          value={reviewerId}
                          onChange={(e) => setReviewerId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                        >
                          <option value="">Chưa chỉ định</option>
                          {effectiveUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                          Mức ưu tiên
                        </label>
                        <select
                          aria-label="Mức ưu tiên"
                          value={priority}
                          onChange={(e) => setPriority(e.target.value as TaskPriority)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                        >
                          <option value="LOW">Thấp</option>
                          <option value="MEDIUM">Trung bình</option>
                          <option value="HIGH">Cao</option>
                          <option value="URGENT">Khẩn cấp</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                        <div>
                          <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                            Ngày bắt đầu
                          </label>
                          <input
                            type="date"
                            aria-label="Ngày bắt đầu"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                            Hạn hoàn thành
                          </label>
                          <input
                            type="datetime-local"
                            aria-label="Hạn hoàn thành"
                            value={dueDateTime}
                            onChange={(e) => setDueDateTime(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                          Giờ ước lượng
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          aria-label="Giờ ước lượng"
                          value={estimatedHours}
                          onChange={(e) => setEstimatedHours(e.target.value !== '' ? Number(e.target.value) : '')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                    </div>
                  ) : (
                    <dl className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Người thực hiện</dt>
                        <dd className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {task.assignee?.name || 'Chưa giao'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Người duyệt</dt>
                        <dd className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {task.reviewer?.name || 'Chưa chỉ định'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Ngày bắt đầu</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">
                          {task.startDate ? formatDateOnly(task.startDate) : 'Chưa đặt'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Hạn hoàn thành</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200 text-right">
                          {task.dueDate ? formatDateTime(task.dueDate) : 'Chưa đặt'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Mốc dự án</dt>
                        <dd className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {task.milestone?.title || 'Chưa gắn mốc'}
                        </dd>
                      </div>
                    </dl>
                  )}
                </section>

                {/* Thẻ ghi giờ làm nhanh */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-indigo-500" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Thời gian làm việc
                      </h3>
                    </div>
                    {canLogWork && (
                      <button
                        type="button"
                        onClick={() => setIsLogWorkOpen(true)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Ghi giờ
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/50">
                      <span className="block text-slate-500 dark:text-slate-400">Ước lượng</span>
                      <span className="mt-0.5 block text-sm font-bold text-slate-900 dark:text-white">
                        {formatHoursLabel(task.estimatedHours, 'Chưa đặt')}
                      </span>
                    </div>
                    <div className="rounded-xl bg-indigo-50/70 p-2.5 dark:bg-indigo-950/30">
                      <span className="block text-indigo-600 dark:text-indigo-400">Thực tế</span>
                      <span className="mt-0.5 block text-sm font-bold text-indigo-700 dark:text-indigo-300">
                        {task.actualHours ?? 0} giờ
                      </span>
                    </div>
                  </div>
                </section>
              </aside>
            </div>
          </div>
        )}

        {/* MODAL GHI GIỜ LÀM */}
        {isLogWorkOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Ghi nhận giờ làm việc
                </h3>
                <button
                  type="button"
                  onClick={() => setIsLogWorkOpen(false)}
                  aria-label="Đóng ghi giờ"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleLogWorkSubmit} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Số giờ đã làm
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="24"
                    value={logHours}
                    onChange={(e) => setLogHours(e.target.value ? Number(e.target.value) : '')}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-transparent p-2 text-xs dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Ngày làm việc
                  </label>
                  <input
                    type="date"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-transparent p-2 text-xs dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nội dung công việc đã làm
                  </label>
                  <textarea
                    value={logNote}
                    onChange={(e) => setLogNote(e.target.value)}
                    placeholder="Mô tả ngắn gọn nội dung..."
                    rows={2}
                    className="w-full rounded-xl border border-slate-200 bg-transparent p-2 text-xs dark:border-slate-700"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsLogWorkOpen(false)}
                    className="rounded-xl px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isLoggingWork}
                    className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isLoggingWork ? 'Đang lưu...' : 'Lưu giờ làm'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL XEM TRƯỚC GỢI Ý AI */}
        <AiBreakdownPreviewModal
          isOpen={isAiPreviewOpen}
          taskTitle={task?.title || ''}
          suggestions={aiSuggestions}
          isLoading={isAiBreakingDown}
          isApplying={isApplyingAi}
          errorMessage={aiError}
          onClose={() => setIsAiPreviewOpen(false)}
          onApply={handleApplyAiSuggestions}
        />
      </div>
    </div>
  );
};

export default TaskDetailsModal;
