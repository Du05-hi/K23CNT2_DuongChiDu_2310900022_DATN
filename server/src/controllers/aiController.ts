import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import {
  taskBreakdown,
  enterpriseTaskBreakdown as geminiEnterpriseBreakdown,
  generateProgressSummary,
  generatePersonalWorkInsights,
  detectProjectRisks,
  parseNaturalLanguageSearch,
  askGeminiWithLiveData,
  LiveDataContext,
  ProjectRiskInput,
  TaskSummaryInput,
  processMultiIntentVoiceCommand,
  VoiceCommandUserTask,
} from '../services/geminiService';
import { canAccessProject } from '../utils/projectAccess';
import {
  excludePersonalProjectWhere,
  excludePersonalTaskWhere,
  isPersonalProject,
  personalProjectWhere,
} from '../utils/personalProject';

/**
 * 1. Tự động phân rã công việc lớn thành tối đa 8 sub-tasks chi tiết bằng Gemini AI
 */
export const breakdownTask = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { title, description } = req.body;

    if (!title || !title.trim()) {
      res.status(200).json({
        success: false,
        message: 'Tiêu đề công việc là bắt buộc để AI phân tích phân tách.',
      });
      return;
    }

    const suggestions = await taskBreakdown(title, description || '');

    res.status(200).json({
      success: true,
      message: 'AI phân tách công việc thành công!',
      data: suggestions,
    });
  } catch (error: any) {
    console.error('[AI][breakdownTask] Lỗi:', error?.message || error);
    res.status(200).json({
      success: false,
      message: 'Trợ lý AI hiện chưa thể phân tích, vui lòng thử lại sau.',
    });
  }
};

/**
 * Phân rã công việc WBS đa tầng & tự động gán Subtasks + DoD checklist bằng Gemini AI Copilot
 */
export const enterpriseTaskBreakdown = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { taskId, taskTitle, title, description, projectScope } = req.body;
    const resolvedTaskId = taskId || req.params?.id;
    const userId = req.user?.id;

    if (!resolvedTaskId && !taskTitle && !title) {
      res.status(400).json({
        success: false,
        message: 'Cần cung cấp taskId hoặc tiêu đề công việc để AI thực hiện phân rã.',
      });
      return;
    }

    let currentTask: any = null;
    let queryTitle = taskTitle || title || '';
    let queryDescription = description || '';
    let queryProjectScope = projectScope || '';

    if (resolvedTaskId) {
      currentTask = await prisma.task.findUnique({
        where: { id: resolvedTaskId },
        include: {
          project: { select: { id: true, name: true } },
          checklists: true,
          subtasks: true,
        },
      });

      if (!currentTask) {
        res.status(404).json({ success: false, message: 'Công việc không tồn tại trong hệ thống.' });
        return;
      }

      if (!req.user || !(await canAccessProject(req.user, currentTask.projectId))) {
        res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập dự án của công việc này.' });
        return;
      }

      queryTitle = currentTask.title;
      queryDescription = currentTask.description || queryDescription;
      queryProjectScope = currentTask.project?.name || queryProjectScope;
    }

    // Gọi Gemini AI phân tích
    const suggestions = await geminiEnterpriseBreakdown(queryTitle, queryDescription, queryProjectScope);

    // Nếu có resolvedTaskId, lưu subtasks và DoD vào Database
    let createdSubtasks: any[] = [];
    let createdChecklists: any[] = [];

    if (currentTask && userId) {
      // 1. Đánh dấu task cha isParent = true
      await prisma.task.update({
        where: { id: currentTask.id },
        data: { isParent: true },
      });

      // 2. Tạo subtasks trong bảng Task
      const basePosition = currentTask.subtasks?.length || 0;
      for (let i = 0; i < suggestions.length; i++) {
        const sub = suggestions[i];
        const newSubtask = await prisma.task.create({
          data: {
            title: sub.title,
            description: sub.description,
            status: 'TODO',
            category: sub.category,
            priority: sub.priority,
            estimatedHours: sub.estimatedHours,
            projectId: currentTask.projectId,
            parentId: currentTask.id,
            isParent: false,
            createdById: userId,
            position: basePosition + i,
          },
          include: {
            assignee: { select: { id: true, name: true, avatar: true } },
          },
        });
        createdSubtasks.push(newSubtask);
      }

      // 3. Tạo tiêu chí DoD (TaskChecklist) gắn với task cha
      const allDodItems: string[] = [];
      suggestions.forEach((sub) => {
        if (Array.isArray(sub.dodChecklist)) {
          sub.dodChecklist.forEach((c) => {
            if (c && !allDodItems.includes(c)) allDodItems.push(c);
          });
        }
      });

      // Lọc các DoD chưa tồn tại
      const existingContents = new Set((currentTask.checklists || []).map((c: any) => c.content));
      const dodToCreate = allDodItems.filter((c) => !existingContents.has(c));

      for (const content of dodToCreate.slice(0, 5)) {
        const cl = await prisma.taskChecklist.create({
          data: {
            taskId: currentTask.id,
            content,
            isRequired: true,
            isCompleted: false,
          },
        });
        createdChecklists.push(cl);
      }

      // Emit socket cập nhật
      const io = req.app.get('io');
      if (io) {
        io.to(`project:${currentTask.projectId}`).emit('task:wbs_generated', {
          taskId: currentTask.id,
          projectId: currentTask.projectId,
          subtasksCount: createdSubtasks.length,
          checklistsCount: createdChecklists.length,
        });
      }
    }

    res.status(200).json({
      success: true,
      message: 'Gemini AI Copilot đã phân rã công việc WBS & thiết lập tiêu chí DoD thành công!',
      data: {
        suggestions,
        createdSubtasks,
        createdChecklists,
      },
    });
  } catch (error: any) {
    console.error('[AI][enterpriseTaskBreakdown] Lỗi:', error?.message || error);
    res.status(500).json({
      success: false,
      message: 'Không thể phân rã công việc bằng AI lúc này.',
      error: error?.message,
    });
  }
};

/**
 * 2. Phân tích tiến độ dự án và sinh báo cáo nhận xét chi tiết bằng tiếng Việt dạng Markdown
 */
export const generateSummary = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { projectId } = req.body;

    if (!projectId) {
      res.status(200).json({
        success: false,
        message: 'Vui lòng cung cấp projectId cần đánh giá tiến độ.',
      });
      return;
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        tasks: {
          include: {
            assignee: {
              select: { name: true },
            },
          },
        },
      },
    });

    if (!project || isPersonalProject(project)) {
      res.status(404).json({
        success: false,
        message: 'Dự án không tồn tại.',
      });
      return;
    }
    if (!req.user || !(await canAccessProject(req.user, project.id))) {
      res.status(200).json({
        success: false,
        message: 'Bạn không có quyền xem dữ liệu của dự án này.',
      });
      return;
    }

    const taskInputs: TaskSummaryInput[] = project.tasks.map((t) => ({
      id: t.id,
      title: t.title || 'Công việc chưa có tiêu đề',
      status: t.status || 'TODO',
      priority: t.priority || 'MEDIUM',
      dueDate: t.dueDate ? t.dueDate.toISOString() : null,
      assigneeName: t.assignee?.name || 'Chưa phân công',
      estimatedHours: typeof t.estimatedHours === 'number' ? t.estimatedHours : 0,
      actualHours: typeof t.actualHours === 'number' ? t.actualHours : 0,
    }));

    const summaryReport = await generateProgressSummary(project.name, taskInputs);

    res.status(200).json({
      success: true,
      data: {
        projectId: project.id,
        projectName: project.name,
        summaryMarkdown: summaryReport,
      },
    });
  } catch (error: any) {
    console.error('[AI][generateSummary] Lỗi:', error?.message || error);
    res.status(200).json({
      success: false,
      message: 'Trợ lý AI hiện chưa thể phân tích, vui lòng thử lại sau.',
    });
  }
};

export const generateMyWorkInsights = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(200).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const tasks = await prisma.task.findMany({
      where: {
        assigneeId: user.id,
        OR: [
          { project: excludePersonalProjectWhere },
          { project: personalProjectWhere, createdById: user.id },
        ],
      },
      orderBy: [{ dueDate: 'asc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        estimatedHours: true,
        actualHours: true,
        project: { select: { name: true } },
      },
    });

    const safeTasks = tasks.map((task) => ({
      id: task.id,
      title: task.title || 'Công việc chưa được đặt tên',
      status: task.status || 'TODO',
      priority: task.priority || 'MEDIUM',
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      estimatedHours: typeof task.estimatedHours === 'number' ? task.estimatedHours : 0,
      actualHours: typeof task.actualHours === 'number' ? task.actualHours : 0,
      projectName: task.project?.name || 'Dự án chưa xác định',
      assigneeName: user.name || 'Bạn',
    }));

    const summaryMarkdown = await generatePersonalWorkInsights(user.name ?? 'nhân viên', safeTasks);

    res.status(200).json({
      success: true,
      data: { summaryMarkdown },
    });
  } catch (error: any) {
    console.error('[AI][generateMyWorkInsights] Lỗi:', error?.message || error);
    res.status(200).json({
      success: false,
      message: 'Trợ lý AI hiện chưa thể phân tích, vui lòng thử lại sau.',
    });
  }
};

/**
 * 3. Tự động nhận diện rủi ro tiềm ẩn của các dự án đang hoạt động
 */
export const detectRisks = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(200).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const whereClause: any = {
      status: { in: ['PLANNING', 'IN_PROGRESS'] },
      ...excludePersonalProjectWhere,
    };

    if (user.role === 'ADMIN') {
      // ADMIN xem toàn bộ
    } else if (user.role === 'MANAGER') {
      whereClause.OR = [
        user.departmentId ? { departmentId: user.departmentId } : undefined,
        { createdById: user.id },
        { members: { some: { userId: user.id } } },
      ].filter(Boolean);
    } else {
      whereClause.OR = [
        { createdById: user.id },
        { members: { some: { userId: user.id } } },
      ];
    }

    const activeProjects = await prisma.project.findMany({
      where: whereClause,
      include: {
        tasks: {
          select: {
            id: true,
            status: true,
            dueDate: true,
            assigneeId: true,
          },
        },
      },
    });

    if (activeProjects.length === 0) {
      res.status(200).json({
        success: true,
        message: 'Hiện không có dự án đang hoạt động nào cần kiểm tra.',
        data: [],
      });
      return;
    }

    const now = new Date();
    const riskInputs: ProjectRiskInput[] = activeProjects.map((p) => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter((t) => t.status === 'DONE').length;
      const inProgressTasks = p.tasks.filter((t) => t.status === 'IN_PROGRESS').length;
      const unassignedTasks = p.tasks.filter((t) => !t.assigneeId).length;
      const overdueTasks = p.tasks.filter(
        (t) => t.status !== 'DONE' && t.dueDate && new Date(t.dueDate) < now
      ).length;

      return {
        projectId: p.id,
        projectName: p.name || 'Dự án chưa đặt tên',
        status: p.status || 'PLANNING',
        totalTasks,
        completedTasks,
        overdueTasks,
        unassignedTasks,
        inProgressTasks,
        startDate: p.startDate ? p.startDate.toISOString() : null,
        endDate: p.endDate ? p.endDate.toISOString() : null,
      };
    });

    const riskWarnings = await detectProjectRisks(riskInputs);

    const normalizedRisks = (Array.isArray(riskWarnings) ? riskWarnings : []).map((r: any) => {
      const rec = Array.isArray(r.recommendations) && r.recommendations.length > 0
        ? r.recommendations.join('. ')
        : typeof r.recommendation === 'string'
        ? r.recommendation
        : 'Theo dõi sát sao các mốc giao hàng và đôn đốc các công việc trọng yếu.';

      const factors = Array.isArray(r.riskFactors) && r.riskFactors.length > 0
        ? r.riskFactors
        : typeof r.description === 'string'
        ? [r.description]
        : ['Tiến độ ổn định.'];

      return {
        projectId: r.projectId || '',
        projectName: r.projectName || 'Dự án',
        title: r.title || (r.projectName ? `Rủi ro: ${r.projectName}` : 'Cảnh báo rủi ro dự án'),
        riskLevel: r.riskLevel || 'LOW',
        recommendation: rec,
        recommendations: Array.isArray(r.recommendations) ? r.recommendations : [rec],
        riskFactors: factors,
        description: factors.join(' • '),
        overallScore: typeof r.overallScore === 'number' ? r.overallScore : 85,
      };
    });

    res.status(200).json({
      success: true,
      message: 'Phân tích rủi ro dự án hoàn tất.',
      data: normalizedRisks,
    });
  } catch (error: any) {
    console.error('[AI][detectRisks] Lỗi:', error?.message || error);
    res.status(200).json({
      success: false,
      message: 'Trợ lý AI đang trong chế độ dự phòng. Dữ liệu rủi ro được cập nhật từ hệ thống quy chuẩn.',
      data: [],
    });
  }
};

/**
 * 4. Tìm kiếm công việc bằng ngôn ngữ tự nhiên (Natural Language Search)
 */
export const searchTasksNL = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { query, projectId } = req.body;

    if (!query || !query.trim()) {
      res.status(200).json({
        success: false,
        message: 'Vui lòng cung cấp nội dung tìm kiếm tự nhiên.',
      });
      return;
    }

    const parsed = await parseNaturalLanguageSearch(query.trim());

    const taskWhere: any = {
      AND: [excludePersonalTaskWhere],
    };

    if (projectId) {
      taskWhere.projectId = projectId;
    }

    if (parsed.status) {
      taskWhere.status = parsed.status;
    }

    if (parsed.priority) {
      taskWhere.priority = parsed.priority;
    }

    if (parsed.isPastDue) {
      taskWhere.dueDate = { lt: new Date() };
      taskWhere.status = { not: 'DONE' };
    }

    if (parsed.keyword) {
      taskWhere.OR = [
        { title: { contains: parsed.keyword } },
        { description: { contains: parsed.keyword } },
      ];
    }

    if (parsed.assigneeName) {
      const matchedUsers = await prisma.user.findMany({
        where: { name: { contains: parsed.assigneeName } },
        select: { id: true },
      });

      if (matchedUsers.length > 0) {
        taskWhere.assigneeId = { in: matchedUsers.map((u) => u.id) };
      }
    }

    const tasks = await prisma.task.findMany({
      where: taskWhere,
      include: {
        assignee: {
          select: { id: true, name: true, avatar: true },
        },
        project: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    res.status(200).json({
      success: true,
      originalQuery: query,
      parsedFilter: parsed,
      total: tasks.length,
      data: tasks,
    });
  } catch (error: any) {
    console.error('[AI][searchTasksNL] Lỗi:', error?.message || error);
    res.status(200).json({
      success: false,
      message: 'Trợ lý AI hiện chưa thể tìm kiếm, vui lòng thử lại sau.',
    });
  }
};

/**
 * 5. Trò chuyện và hỏi đáp dữ liệu dự án thời gian thực (Live Data-Aware Chat Assistant)
 */
export const chatWithLiveData = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { query, message, history } = req.body;
    const userQuery = (query || message || '').trim();

    if (!userQuery) {
      res.status(400).json({ success: false, message: 'Vui lòng cung cấp nội dung câu hỏi.' });
      return;
    }

    // Bảo mật RBAC cho EMPLOYEE: chặn hỏi dữ liệu, lương, KPI của nhân sự khác
    if (user.role === 'EMPLOYEE') {
      const qLower = userQuery.toLowerCase();
      const asksSelfOnly = /\b(của tôi|của mình|tôi|bản thân)\b/.test(qLower);
      const asksSalaryOrKpi = /\b(lương|thu nhập|bảng lương|payroll|kpi|thưởng p3|phụ cấp)\b/.test(qLower);
      const asksOthers =
        /\b(người khác|nhân viên khác|nhân sự khác|đồng nghiệp|toàn công ty|công ty|phòng ban|trưởng phòng|giám đốc|manager|admin)\b/.test(qLower) ||
        (/\b(của|cho)\s+[a-zà-ỹ]{2,}/i.test(qLower) && !asksSelfOnly);

      if ((asksSalaryOrKpi && !asksSelfOnly) || asksOthers) {
        res.status(200).json({
          success: true,
          query: userQuery,
          answer:
            'Theo chính sách phân quyền bảo mật của TaskFlow AI, tài khoản Nhân viên (EMPLOYEE) chỉ được phép tra cứu thông tin công việc và dự án trong phạm vi của chính bạn, không thể truy cập dữ liệu, lương hoặc KPI của nhân sự khác.',
          stats: null,
          restricted: true,
          timestamp: new Date().toISOString(),
        });
        return;
      }
    }

    // 1. Phân quyền và truy vấn toàn bộ dữ liệu dự án thời gian thực mà user có quyền truy cập
    let projectWhere: any = excludePersonalProjectWhere;
    if (user.role !== 'ADMIN') {
      const orConditions: any[] = [
        { createdById: user.id },
        { members: { some: { userId: user.id } } },
        { tasks: { some: { assigneeId: user.id } } },
      ];

      if (user.role === 'MANAGER' && user.departmentId) {
        orConditions.push({ departmentId: user.departmentId });
      }

      projectWhere = { AND: [excludePersonalProjectWhere, { OR: orConditions }] };
    }

    const projects = await prisma.project.findMany({
      where: projectWhere,
      include: {
        tasks: {
          where: {
            project: excludePersonalProjectWhere,
            ...(user.role === 'EMPLOYEE' ? { assigneeId: user.id } : {}),
          },
          include: {
            assignee: { select: { id: true, name: true, email: true } },
          },
          orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }],
        },
        members: {
          ...(user.role === 'EMPLOYEE' ? { where: { userId: user.id } } : {}),
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
          },
        },
      },
    });

    // 2. Gom toàn bộ tasks và tính toán chỉ số thống kê
    // 2. Cung cap Ngu canh Thoi gian thuc (Real-time Clock Context)
    const now = new Date();
    const formattedTime = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const formattedDate = now.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const fullDateTimeStr = `${formattedTime} - ${formattedDate}`;
    const allTasksMap = new Map<string, any>();

    projects.forEach((proj) => {
      proj.tasks.forEach((t) => {
        const dueDate = t.dueDate ? new Date(t.dueDate) : null;
        const isOverdue = t.status !== 'DONE' && Boolean(dueDate && dueDate < now);
        allTasksMap.set(t.id, {
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: dueDate ? dueDate.toISOString() : null,
          isOverdue,
          assigneeName: t.assignee?.name || 'Chưa giao',
          assigneeId: t.assigneeId,
          projectId: proj.id,
          projectName: proj.name,
        });
      });
    });

    const allTasks = Array.from(allTasksMap.values());
    const totalTasks = allTasks.length;
    const completedTasks = allTasks.filter((t) => t.status === 'DONE').length;
    const inProgressTasks = allTasks.filter((t) => t.status === 'IN_PROGRESS').length;
    const reviewTasks = allTasks.filter((t) => t.status === 'REVIEW').length;
    const todoTasks = allTasks.filter((t) => t.status === 'TODO').length;
    const overdueTasks = allTasks.filter((t) => t.isOverdue).length;
    const urgentTasks = allTasks.filter((t) => t.priority === 'URGENT').length;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const myTasks = allTasks.filter((t) => t.assigneeId === user.id);
    const myOverdueTasks = myTasks.filter((t) => t.isOverdue).length;

    const liveContext: LiveDataContext = {
      user: {
        id: user.id,
        name: user.name || 'Người dùng',
        email: user.email || '',
        role: user.role,
      },
      stats: {
        totalProjects: projects.length,
        totalTasks,
        completedTasks,
        inProgressTasks,
        reviewTasks,
        todoTasks,
        overdueTasks,
        urgentTasks,
        completionRate,
        myTotalTasks: myTasks.length,
        myOverdueTasks,
      },
      projects: projects.map((p) => {
        const pDone = p.tasks.filter((t) => t.status === 'DONE').length;
        const pTotal = p.tasks.length;
        return {
          id: p.id,
          name: p.name,
          status: p.status,
          taskCount: pTotal,
          completedCount: pDone,
          progress: pTotal > 0 ? Math.round((pDone / pTotal) * 100) : 0,
        };
      }),
      tasks: allTasks,
      currentTime: {
        formattedTime,
        formattedDate,
        fullDateTimeStr,
        iso: now.toISOString(),
      },
    };

    // 3. Gửi câu hỏi và dữ liệu live sang Gemini AI (hoặc Smart Intent Fallback nếu không có kết nối)
    const answer = await askGeminiWithLiveData(userQuery, liveContext, history);

    res.status(200).json({
      success: true,
      query: userQuery,
      answer,
      stats: liveContext.stats,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[AI][chatWithLiveData] Lỗi:', error?.message || error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xử lý câu hỏi với dữ liệu live.',
      error: error.message,
    });
  }
};

/**
 * 6. Xử lý khẩu lệnh giọng nói tiếng Việt đa ý định (Multi-Intent Voice Engine)
 * Hỗ trợ: COMPLETE_TASK, UNCOMPLETE_TASK, CREATE_TASK, QUERY_SCHEDULE, NAVIGATE
 */
export const handleVoiceCommand = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { transcript, text, currentDate, tasks: clientTasks } = req.body;
    const spokenText = (transcript || text || '').trim();

    if (!spokenText) {
      res.status(400).json({ success: false, message: 'Nội dung khẩu lệnh giọng nói không được để trống.' });
      return;
    }

    // 1. Thu thập danh sách tasks của người dùng (từ client hoặc từ DB)
    let userTasks: VoiceCommandUserTask[] = [];
    if (Array.isArray(clientTasks) && clientTasks.length > 0) {
      userTasks = clientTasks.map((t: any) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate || t.deadline || null,
        projectName: t.projectName || t.project?.name,
      }));
    } else {
      const dbTasks = await prisma.task.findMany({
        where: {
          OR: [
            { assigneeId: userId },
            { createdById: userId },
            { project: { members: { some: { userId } } } },
          ],
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          project: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 60,
      });

      userTasks = dbTasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        projectName: t.project?.name,
      }));
    }

    // 2. Phân tích ý định bằng Gemini NLU
    const voiceResult = await processMultiIntentVoiceCommand({
      transcript: spokenText,
      userId,
      currentDate: currentDate || new Date(),
      userTasks,
    });

    const io = req.app.get('io');

    // 3. Thực thi hành động cho các intent cập nhật trạng thái nếu tìm thấy task
    if (voiceResult.intent === 'COMPLETE_TASK' && voiceResult.data.targetTaskId) {
      const targetId = voiceResult.data.targetTaskId;
      const existing = await prisma.task.findUnique({
        where: { id: targetId },
        include: { project: true },
      });

      if (existing) {
        const updatedTask = await prisma.task.update({
          where: { id: targetId },
          data: {
            status: 'DONE',
            completedAt: new Date(),
          },
          include: {
            assignee: { select: { id: true, name: true, avatar: true } },
            project: { select: { id: true, name: true } },
          },
        });

        if (io) {
          io.to(`project:${existing.projectId}`).emit('task:status_changed', {
            taskId: targetId,
            projectId: existing.projectId,
            oldStatus: existing.status,
            newStatus: 'DONE',
            task: updatedTask,
          });
          io.to(`user:${userId}`).emit('task:status_changed', {
            taskId: targetId,
            newStatus: 'DONE',
            task: updatedTask,
          });
          io.to(`user:${userId}`).emit('task:completed', {
            taskId: targetId,
            title: updatedTask.title,
          });
          io.emit('calendar:refresh', { taskId: targetId, status: 'DONE' });
        }

        voiceResult.actionMessage = `✓ Đã đánh dấu hoàn thành: "${updatedTask.title}"`;
        voiceResult.speechFeedback = `Đã đánh dấu hoàn thành công việc ${updatedTask.title}.`;
        (voiceResult.data as any).task = updatedTask;
      }
    } else if (voiceResult.intent === 'UNCOMPLETE_TASK' && voiceResult.data.targetTaskId) {
      const targetId = voiceResult.data.targetTaskId;
      const existing = await prisma.task.findUnique({
        where: { id: targetId },
        include: { project: true },
      });

      if (existing) {
        const updatedTask = await prisma.task.update({
          where: { id: targetId },
          data: {
            status: 'IN_PROGRESS',
            completedAt: null,
          },
          include: {
            assignee: { select: { id: true, name: true, avatar: true } },
            project: { select: { id: true, name: true } },
          },
        });

        if (io) {
          io.to(`project:${existing.projectId}`).emit('task:status_changed', {
            taskId: targetId,
            projectId: existing.projectId,
            oldStatus: existing.status,
            newStatus: 'IN_PROGRESS',
            task: updatedTask,
          });
          io.to(`user:${userId}`).emit('task:status_changed', {
            taskId: targetId,
            newStatus: 'IN_PROGRESS',
            task: updatedTask,
          });
          io.emit('calendar:refresh', { taskId: targetId, status: 'IN_PROGRESS' });
        }

        voiceResult.actionMessage = `Đã chuyển về chưa hoàn thành: "${updatedTask.title}"`;
        voiceResult.speechFeedback = `Đã chuyển công việc ${updatedTask.title} về trạng thái chưa hoàn thành.`;
        (voiceResult.data as any).task = updatedTask;
      }
    }

    res.status(200).json({
      success: true,
      intent: voiceResult.intent,
      actionMessage: voiceResult.actionMessage,
      speechFeedback: voiceResult.speechFeedback,
      data: voiceResult.data,
    });
  } catch (error: any) {
    console.error('[AI][handleVoiceCommand] Lỗi:', error?.message || error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xử lý khẩu lệnh giọng nói.',
      error: error.message,
    });
  }
};
