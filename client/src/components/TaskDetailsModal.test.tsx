import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TaskDetailsModal from './TaskDetailsModal';
import type { Task } from '@/services/taskService';

const mocks = vi.hoisted(() => ({
  getTaskById: vi.fn(),
  updateTask: vi.fn(),
  getProjectMilestones: vi.fn().mockResolvedValue([]),
  getTasksByProject: vi.fn().mockResolvedValue([]),
  user: { id: 'owner-1', role: 'EMPLOYEE', departmentId: 'dept-1' },
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/services/taskService', () => ({
  default: {
    getTaskById: mocks.getTaskById,
    updateTask: mocks.updateTask,
    getProjectMilestones: mocks.getProjectMilestones,
    getTasksByProject: mocks.getTasksByProject,
  },
}));
vi.mock('@/services/apiClient', () => ({ apiClient: { get: vi.fn() } }));

function renderModal(task: Task) {
  mocks.getTaskById.mockResolvedValue(task);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TaskDetailsModal taskId={task.id} onTaskUpdated={vi.fn()} onClose={vi.fn()} />
    </QueryClientProvider>
  );
}

const baseTask: Task = {
  id: 'task-1',
  title: 'Demo task',
  status: 'TODO',
  priority: 'MEDIUM',
  projectId: 'project-1',
  createdById: 'owner-1',
  createdAt: '',
  updatedAt: '',
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TaskDetailsModal', () => {
  it('uses the simple personal-task view without project tabs or QA', async () => {
    renderModal({
      ...baseTask,
      isPersonal: true,
      project: { id: 'personal-1', name: 'Công việc cá nhân & Lịch hẹn' },
    });

    await screen.findByRole('button', { name: 'Đánh dấu hoàn thành' });
    expect(screen.getByRole('heading', { name: 'Thông tin' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mô tả' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Việc nhỏ cần làm' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Thời gian' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Tệp đính kèm' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Ghi chú/ })).toBeTruthy();
    expect(screen.getByText(/Tạo lúc/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xóa việc' })).toBeTruthy();
    expect(screen.queryByText('Nâng cao')).toBeNull();
    expect(screen.queryByText(/Gemini|QA|DoD|WBS|Dependencies|3P/i)).toBeNull();
  });

  it('saves an edited personal-task title through the existing task update API', async () => {
    mocks.updateTask.mockResolvedValue({ ...baseTask, title: 'Việc mới' });
    renderModal({
      ...baseTask,
      isPersonal: true,
      project: { id: 'personal-1', name: 'Công việc cá nhân & Lịch hẹn' },
    });

    const title = await screen.findByRole('textbox', { name: 'Tiêu đề việc cá nhân' });
    fireEvent.change(title, { target: { value: 'Việc mới' } });
    fireEvent.blur(title);

    await waitFor(() => {
      expect(mocks.updateTask).toHaveBeenCalledWith('task-1', { title: 'Việc mới' });
    });
  });

  it('does not render a QA section for a completed project task without rejection', async () => {
    renderModal({
      ...baseTask,
      status: 'DONE',
      project: { id: 'project-1', name: 'Project' },
    });

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo task' })).toBeTruthy());
    expect(screen.queryByText(/Nghiệm thu công việc/)).toBeNull();
  });

  it('renders dependencies and comments tabs in main area and shows read-only badge for employee', async () => {
    renderModal({
      ...baseTask,
      status: 'TODO',
      project: { id: 'project-1', name: 'Project' },
    });

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo task' })).toBeTruthy());
    expect(screen.getByText('Chế độ chỉ xem')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Phụ thuộc/ }));
    expect(screen.getByText('Liên kết phụ thuộc công việc')).toBeTruthy();
    expect(screen.getByText('Chưa có liên kết phụ thuộc nào')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Trao đổi/ }));
    expect(screen.getByText('Chưa có bình luận nào')).toBeTruthy();
  });

  it('distinguishes unset estimatedHours ("Chưa đặt") from 0 ("0 giờ") and shows empty checklist/subtask states', async () => {
    renderModal({
      ...baseTask,
      estimatedHours: null as unknown as number,
      actualHours: 0,
      project: { id: 'project-1', name: 'Project' },
    });

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo task' })).toBeTruthy());
    expect(screen.getAllByText('Chưa đặt').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Ước lượng: Chưa đặt/)).toBeTruthy();
    expect(screen.getByText('Chưa có tiêu chí')).toBeTruthy();
    expect(screen.getByText('Chưa có công việc con')).toBeTruthy();
    expect(screen.queryByText('0/0 hoàn thành')).toBeNull();

    cleanup();
    renderModal({
      ...baseTask,
      estimatedHours: 0,
      actualHours: 2,
      project: { id: 'project-1', name: 'Project' },
    });

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo task' })).toBeTruthy());
    expect(screen.getByText(/Ước lượng: 0 giờ/)).toBeTruthy();
  });
});
