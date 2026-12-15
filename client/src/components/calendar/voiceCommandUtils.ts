export interface ParsedVoiceCommand {
  rawText: string;
  actionType: 'CREATE_TASK' | 'SUMMARY' | 'SUMMARY_DATE' | 'SEARCH' | 'AI_PROMPT' | 'UNKNOWN';
  targetDate?: string; // YYYY-MM-DD
  dateRange?: { start: string; end: string };
  filterTarget?: 'PENDING' | 'ALL' | 'PROJECTS' | 'TASKS';
  taskData?: {
    title: string;
    date: string; // YYYY-MM-DD
    time: string; // HH:mm
    deadline?: string; // ISO 8601 string
    dueDate?: string; // ISO 8601 string
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  };
  searchQuery?: string;
  confidence?: number;
}

/**
 * Âm thanh hoàn thành Web Audio API (Ding Chime) không phụ thuộc file mạng
 */
export const playSuccessSound = () => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now); // E5
    gain1.gain.setValueAtTime(0.12, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.22);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(987.77, now + 0.1); // B5
    gain2.gain.setValueAtTime(0.18, now + 0.1);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.1);
    osc2.stop(now + 0.45);
  } catch (err) {
    // Ignore audio permission/context errors
  }
};

/**
 * Helper format date to YYYY-MM-DD
 */
export const formatDateKey = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export interface ExtractedDateInfo {
  dateStr: string; // 'YYYY-MM-DD'
  dateObj: Date;
  hasExplicitDate: boolean;
  isWeekScope?: boolean;
  weekRange?: { start: string; end: string };
  matchedPhrase?: string;
}

/**
 * HÀM BÓC TÁCH NGÀY ĐA DẠNG TỪ CÂU NÓI TIẾNG VIỆT (Target Date Resolution)
 * - "ngày 29", "ngày 29 tháng 10", "29/10", "ngày 29/10/2026" -> '2026-10-29'
 * - "hôm nay" -> Ngày hiện tại (local YYYY-MM-DD)
 * - "ngày mai", "mai" -> Ngày hiện tại + 1
 * - "ngày mốt", "ngày kia" -> Ngày hiện tại + 2
 * - "tuần này", "tuần tới / tuần sau" -> Phạm vi tuần (startOfWeek, endOfWeek)
 */
export const extractDateFromVoiceText = (text: string, baseDate = new Date()): ExtractedDateInfo => {
  const lower = text.toLowerCase();
  const currentYear = 2026;
  const baseYear = baseDate.getFullYear() >= 2026 ? baseDate.getFullYear() : currentYear;
  const currentMonth = baseDate.getMonth() + 1; // 1-indexed

  // 1. Phạm vi tuần: "tuần này", "tuần tới", "tuần sau"
  if (lower.includes('tuần này')) {
    const monday = new Date(baseDate);
    const day = monday.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    monday.setDate(monday.getDate() + diff);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    return {
      dateStr: formatDateKey(monday),
      dateObj: monday,
      hasExplicitDate: true,
      isWeekScope: true,
      weekRange: {
        start: formatDateKey(monday),
        end: formatDateKey(sunday),
      },
      matchedPhrase: 'tuần này',
    };
  }

  if (lower.includes('tuần sau') || lower.includes('tuần tới')) {
    const monday = new Date(baseDate);
    const day = monday.getDay();
    const diff = (day === 0 ? -6 : 1 - day) + 7;
    monday.setDate(monday.getDate() + diff);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    return {
      dateStr: formatDateKey(monday),
      dateObj: monday,
      hasExplicitDate: true,
      isWeekScope: true,
      weekRange: {
        start: formatDateKey(monday),
        end: formatDateKey(sunday),
      },
      matchedPhrase: lower.includes('tuần sau') ? 'tuần sau' : 'tuần tới',
    };
  }

  // 2. Ngày tương đối: "hôm nay", "ngày mai", "ngày mốt", "ngày kia"
  if (lower.includes('hôm nay')) {
    const d = new Date(baseDate);
    d.setFullYear(baseYear);
    return {
      dateStr: formatDateKey(d),
      dateObj: d,
      hasExplicitDate: true,
      matchedPhrase: 'hôm nay',
    };
  }

  if (lower.includes('ngày mai') || /\bmai\b/i.test(lower) || lower.includes('hôm sau')) {
    const d = new Date(baseDate);
    d.setFullYear(baseYear);
    d.setDate(d.getDate() + 1);
    return {
      dateStr: formatDateKey(d),
      dateObj: d,
      hasExplicitDate: true,
      matchedPhrase: 'ngày mai',
    };
  }

  if (lower.includes('ngày mốt') || lower.includes('ngày kia') || lower.includes('hôm kia')) {
    const d = new Date(baseDate);
    d.setFullYear(baseYear);
    d.setDate(d.getDate() + 2);
    return {
      dateStr: formatDateKey(d),
      dateObj: d,
      hasExplicitDate: true,
      matchedPhrase: lower.includes('ngày mốt') ? 'ngày mốt' : 'ngày kia',
    };
  }

  // 3. Ngày dạng "ngày DD/MM/YYYY" hoặc "DD/MM/YYYY" hoặc "ngày DD/MM" hoặc "DD/MM" (VD: "ngày 29/10/2026", "29/10")
  const slashRegex = /(?:vào\s+)?(?:ngày\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i;
  const slashMatch = lower.match(slashRegex);
  if (slashMatch) {
    const day = parseInt(slashMatch[1], 10);
    const month = parseInt(slashMatch[2], 10);
    const year = slashMatch[3] ? parseInt(slashMatch[3], 10) : baseYear;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const d = new Date(year, month - 1, day);
      return {
        dateStr: formatDateKey(d),
        dateObj: d,
        hasExplicitDate: true,
        matchedPhrase: slashMatch[0],
      };
    }
  }

  // 4. Ngày dạng chữ: "ngày DD tháng MM năm YYYY" hoặc "ngày DD tháng MM" (VD: "ngày 29 tháng 10")
  const wordDmRegex = /(?:vào\s+)?ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s+năm\s+(\d{4}))?/i;
  const wordDmMatch = lower.match(wordDmRegex);
  if (wordDmMatch) {
    const day = parseInt(wordDmMatch[1], 10);
    const month = parseInt(wordDmMatch[2], 10);
    const year = wordDmMatch[3] ? parseInt(wordDmMatch[3], 10) : baseYear;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const d = new Date(year, month - 1, day);
      return {
        dateStr: formatDateKey(d),
        dateObj: d,
        hasExplicitDate: true,
        matchedPhrase: wordDmMatch[0],
      };
    }
  }

  // 5. Ngày dạng "tháng MM ngày DD"
  const monthDayRegex = /(?:vào\s+)?tháng\s+(\d{1,2})\s+ngày\s+(\d{1,2})(?:\s+năm\s+(\d{4}))?/i;
  const monthDayMatch = lower.match(monthDayRegex);
  if (monthDayMatch) {
    const month = parseInt(monthDayMatch[1], 10);
    const day = parseInt(monthDayMatch[2], 10);
    const year = monthDayMatch[3] ? parseInt(monthDayMatch[3], 10) : baseYear;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const d = new Date(year, month - 1, day);
      return {
        dateStr: formatDateKey(d),
        dateObj: d,
        hasExplicitDate: true,
        matchedPhrase: monthDayMatch[0],
      };
    }
  }

  // 6. Ngày dạng chỉ có số ngày: "ngày DD" (VD: "ngày 29", "ngày 22", "ngày 28")
  // Đảm bảo không dính dấu "/" hoặc ":" hoặc chữ "tháng" phía sau
  const dayOnlyRegex = /(?:vào\s+)?ngày\s+(\d{1,2})(?!\s*[\/:])(?!\s*tháng)/i;
  const dayOnlyMatch = lower.match(dayOnlyRegex);
  if (dayOnlyMatch) {
    const day = parseInt(dayOnlyMatch[1], 10);
    if (day >= 1 && day <= 31) {
      const d = new Date(baseYear, currentMonth - 1, day);
      return {
        dateStr: formatDateKey(d),
        dateObj: d,
        hasExplicitDate: true,
        matchedPhrase: dayOnlyMatch[0],
      };
    }
  }

  // 7. Thứ trong tuần: "thứ [X] tuần sau" hoặc "thứ [X]"
  const dowMatch = lower.match(/thứ\s+(2|3|4|5|6|7|hai|ba|bốn|năm|sáu|bảy|chủ nhật)(?:\s+(tuần sau|tuần tới))?/i);
  if (dowMatch) {
    const dowMap: Record<string, number> = {
      '2': 1, 'hai': 1,
      '3': 2, 'ba': 2,
      '4': 3, 'bốn': 3,
      '5': 4, 'năm': 4,
      '6': 5, 'sáu': 5,
      '7': 6, 'bảy': 6,
      'chủ nhật': 0, 'cn': 0,
    };
    const targetDow = dowMap[dowMatch[1].toLowerCase()] ?? 1;
    const isNextWeek = !!dowMatch[2];
    const currentDow = baseDate.getDay();
    let diff = targetDow - currentDow;
    if (diff <= 0 || isNextWeek) {
      diff += 7;
    }
    const d = new Date(baseDate);
    d.setFullYear(baseYear);
    d.setDate(d.getDate() + diff);
    return {
      dateStr: formatDateKey(d),
      dateObj: d,
      hasExplicitDate: true,
      matchedPhrase: dowMatch[0],
    };
  }

  // Mặc định: Ngày hôm nay
  const defaultDate = new Date(baseDate);
  defaultDate.setFullYear(baseYear);
  return {
    dateStr: formatDateKey(defaultDate),
    dateObj: defaultDate,
    hasExplicitDate: false,
  };
};

/**
 * BỘ PHÂN TÍCH NGÔN NGỮ TỰ NHIÊN (VOICE NLP PARSER) CẤP ĐỘ PRO MAX
 * Điều phối đa luồng Intent:
 * 1. CREATE_TASK (Thêm, tạo, đặt lịch, nhắc nhở)
 * 2. SUMMARY_DATE / SUMMARY (Tóm tắt, báo cáo, ngày X có việc gì)
 * 3. FILTER_SEARCH (Lọc, tìm kiếm)
 */
export const processVoiceIntent = (transcript: string): ParsedVoiceCommand => {
  const rawText = transcript.trim();
  const lower = rawText.toLowerCase();

  // Bóc tách ngày tháng theo bộ phân giải ngày tiếng Việt toàn diện
  const dateInfo = extractDateFromVoiceText(rawText);

  // Nhận diện từ khóa hành động tạo / thêm công việc
  const hasCreateKeywords =
    lower.includes('thêm') ||
    lower.includes('tạo') ||
    lower.includes('lập') ||
    lower.includes('đặt lịch') ||
    lower.includes('lên lịch') ||
    lower.includes('nhắc nhở') ||
    lower.includes('ghi chú lịch') ||
    lower.includes('thêm việc') ||
    lower.includes('tạo việc');

  // ==============================================================
  // 1. Ý ĐỊNH: TÓM TẮT & BÁO CÁO LỊCH TRÌNH (SUMMARY_DATE / SUMMARY)
  // Kích hoạt khi KHÔNG phải là câu lệnh tạo việc, và chứa các cụm:
  // "tóm tắt", "báo cáo", "có việc gì", "có gì", "làm gì", "có task gì", "tổng quan"
  // VD: "tóm tắt công việc ngày 29", "ngày 29 có việc gì", "ngày 29 làm gì"
  // ==============================================================
  const isSummaryPhrase =
    !hasCreateKeywords &&
    (lower.includes('tóm tắt') ||
      lower.includes('báo cáo') ||
      lower.includes('có việc gì') ||
      lower.includes('có task gì') ||
      lower.includes('có gì') ||
      lower.includes('làm gì') ||
      lower.includes('lịch trình') ||
      lower.includes('tổng quan') ||
      lower.includes('xem tóm tắt'));

  if (isSummaryPhrase) {
    // Nếu có ngày cụ thể (ví dụ: ngày 29, 29/10, ngày mai, hôm nay,...) -> Intent BẮT BUỘC: SUMMARY_DATE
    if (dateInfo.hasExplicitDate && !dateInfo.isWeekScope) {
      return {
        rawText,
        actionType: 'SUMMARY_DATE',
        targetDate: dateInfo.dateStr,
        confidence: 0.98,
      };
    }

    // Nếu hỏi theo tuần hoặc tổng quan
    return {
      rawText,
      actionType: 'SUMMARY',
      targetDate: dateInfo.dateStr,
      dateRange: dateInfo.weekRange,
      confidence: 0.96,
    };
  }

  // ==============================================================
  // 2. Ý ĐỊNH: TẠO CÔNG VIỆC / THÊM LỊCH HẸN (CREATE_TASK)
  // ==============================================================
  if (hasCreateKeywords) {
    // A. Ngày: Lấy từ dateInfo đã bóc tách
    const targetDate = dateInfo.dateObj;
    const dateFormatted = dateInfo.dateStr;

    // B. Giờ: Nhận diện "lúc 21:10", "21:10", "21 giờ 10", "21h10", "lúc 9 giờ tối"
    let targetTime = '09:00';
    let hasExplicitTime = false;

    const timePatterns = [
      /(?:và\s+)?(?:vào\s+lúc|lúc|hồi)\s*(\d{1,2})(?::|h|\s*giờ\s*|g)(\d{1,2})?(?:\s*(phút|sáng|chiều|tối))?/i,
      /(\d{1,2}):(\d{2})(?:\s*(phút|sáng|chiều|tối))?/i,
      /(\d{1,2})\s*h\s*(\d{1,2})?(?:\s*(sáng|chiều|tối))?/i,
      /(?:và\s+)?(?:vào\s+lúc|lúc)\s*(\d{1,2})\s*(?:giờ)?(?:\s*(sáng|chiều|tối))?/i,
      /(\d{1,2})\s*(?:giờ)(?:\s*(\d{1,2}))?(?:\s*(phút|sáng|chiều|tối))?/i,
    ];

    for (const pat of timePatterns) {
      const tMatch = lower.match(pat);
      if (tMatch) {
        let h = parseInt(tMatch[1], 10);
        let m = tMatch[2] ? parseInt(tMatch[2], 10) : 0;
        const period = (tMatch[3] || '').toLowerCase();

        if (period === 'chiều' && h < 12) h += 12;
        if (period === 'tối' && h < 12 && h !== 12) h += 12;
        if (period === 'sáng' && h === 12) h = 0;

        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          targetTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          hasExplicitTime = true;
          break;
        }
      }
    }

    // C. Mức ưu tiên (Priority)
    let priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' = 'MEDIUM';
    if (
      lower.includes('khẩn cấp') ||
      lower.includes('gấp') ||
      lower.includes('quan trọng') ||
      lower.includes('urgent')
    ) {
      priority = 'URGENT';
    } else if (lower.includes('ưu tiên cao') || lower.includes('mức cao') || lower.includes('high')) {
      priority = 'HIGH';
    } else if (lower.includes('ưu tiên thấp') || lower.includes('mức thấp') || lower.includes('low')) {
      priority = 'LOW';
    }

    // D. Trích xuất Tiêu đề (Title) sạch:
    // Loại bỏ từ chỉ ngày, chỉ giờ, từ khóa tạo và mức ưu tiên
    let cleanTitle = rawText
      // Bỏ giờ
      .replace(/(?:và\s+)?(?:vào\s+)?(?:lúc|hồi)\s*\d{1,2}(?::|h|\s*giờ\s*|g)\d{0,2}(?:\s*(?:phút|sáng|chiều|tối))?/gi, '')
      .replace(/(?:và\s+)?(?:vào\s+)?(?:lúc|hồi)\s*\d{1,2}(?:\s*giờ|\s*h)?(?:\s*\d{1,2}(?:\s*phút)?)?(?:\s*(?:sáng|chiều|tối))?/gi, '')
      .replace(/(?:và\s+)?(?:vào\s+)?lúc\s*\d{1,2}:\d{2}(?:\s*(?:sáng|chiều|tối))?/gi, '')
      .replace(/(?:và\s+)?\d{1,2}:\d{2}/gi, '')
      .replace(/(?:và\s+)?\d{1,2}\s*(?:giờ|h)(?:\s*\d{1,2}(?:\s*phút)?)?(?:\s*(?:sáng|chiều|tối))?/gi, '')
      // Bỏ ngày dạng slash (29/10/2026, 29/10)
      .replace(/(?:vào\s+)?(?:ngày\s+)?\d{1,2}\/\d{1,2}(?:\/\d{4})?/gi, '')
      // Bỏ ngày dạng chữ (ngày 29 tháng 10 năm 2026, ngày 29 tháng 10)
      .replace(/(?:vào\s+)?ngày\s+\d{1,2}\s+tháng\s+\d{1,2}(?:\s+năm\s+\d{4})?/gi, '')
      // Bỏ ngày DD (ngày 29, ngày 28)
      .replace(/(?:vào\s+)?ngày\s+\d{1,2}(?!\s*[\/:])(?!\s*tháng)/gi, '')
      // Bỏ từ chỉ ngày tương đối
      .replace(/(?:vào\s+)?(?:hôm nay|ngày mai|ngày kia|ngày mốt|hôm sau)/gi, '')
      .replace(/(?:vào\s+)?thứ\s+(?:\d+|hai|ba|bốn|năm|sáu|bảy|chủ nhật)(?:\s+(?:tuần sau|tuần tới))?/gi, '')
      // Bỏ mức ưu tiên
      .replace(/(?:mức\s+)?(?:khẩn cấp|gấp|quan trọng|urgent|ưu tiên cao|mức cao|high|ưu tiên thấp|mức thấp|low)/gi, '')
      // Bỏ tiền tố hành động
      .replace(/^(?:hãy\s+)?(?:thêm|tạo|lập|nhắc nhở|nhắc|hẹn|đặt lịch|lên lịch|ghi chú|deadline)\s+(?:cho tôi\s+|tôi\s+|mình\s+)?(?:vào|công việc|việc|task|lịch hẹn|sự kiện)?\s*/gi, '')
      // Bỏ đại từ nhân xưng hoặc từ nối thừa ở đầu/cuối
      .replace(/^(?:tôi\s+|mình\s+|hãy\s+)/gi, '')
      .replace(/^(?:vào\s+ngày\s+|vào\s+|và\s+|là\s+|rằng\s+|về\s+|cần\s+)/gi, '')
      .replace(/(?:\s+vào|\s+và|\s+lúc|\s+hạn chót|\s+deadline)+$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    cleanTitle = cleanTitle.replace(/^[,.\s-]+|[,.\s-]+$/g, '').trim();

    if (!cleanTitle) {
      cleanTitle = 'Công việc thêm bằng giọng nói';
    } else {
      cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
    }

    const [hPart, mPart] = targetTime.split(':').map((num) => parseInt(num, 10) || 0);
    const deadlineObj = new Date(
      targetDate.getFullYear(),
      targetDate.getMonth(),
      targetDate.getDate(),
      hPart,
      mPart,
      0
    );

    return {
      rawText,
      actionType: 'CREATE_TASK',
      confidence: dateInfo.hasExplicitDate || hasExplicitTime ? 0.98 : 0.88,
      targetDate: dateFormatted,
      taskData: {
        title: cleanTitle,
        date: dateFormatted,
        time: targetTime,
        deadline: deadlineObj.toISOString(),
        dueDate: deadlineObj.toISOString(),
        priority,
      },
    };
  }

  // ==============================================================
  // 3. Ý ĐỊNH: TÌM KIẾM & BỘ LỌC (SEARCH / FILTER_SEARCH)
  // Chỉ kích hoạt khi yêu cầu tìm kiếm, lọc task trễ hạn, việc cá nhân, dự án,...
  // ==============================================================
  let filterTarget: 'ALL' | 'PENDING' | 'PROJECTS' | 'TASKS' | undefined = undefined;

  if (
    lower.includes('quá hạn') ||
    lower.includes('cần xử lý') ||
    lower.includes('trễ hạn') ||
    lower.includes('chưa xong')
  ) {
    filterTarget = 'PENDING';
  } else if (
    lower === 'tất cả' ||
    lower === 'toàn bộ' ||
    lower.includes('xem tất cả') ||
    lower.includes('tất cả việc')
  ) {
    filterTarget = 'ALL';
  } else if (lower.includes('dự án')) {
    filterTarget = 'PROJECTS';
  } else if (lower.includes('công việc') || lower.includes('task')) {
    filterTarget = 'TASKS';
  }

  const isSearchAction =
    lower.startsWith('tìm') ||
    lower.startsWith('lọc') ||
    lower.startsWith('tra cứu') ||
    lower.startsWith('xem') ||
    !!filterTarget;

  if (isSearchAction) {
    const cleanSearch = rawText
      .replace(/^(tìm|lọc|tra cứu|xem|kiểm tra|danh sách)\s+/i, '')
      .replace(/(các|công việc|task|nhiệm vụ)?\s*(quá hạn|cần xử lý|trễ hạn|chưa xong)/gi, '')
      .trim();

    return {
      rawText,
      actionType: 'SEARCH',
      filterTarget: filterTarget || 'ALL',
      searchQuery: cleanSearch || rawText,
      confidence: 0.92,
    };
  }

  // Mặc định hỗ trợ tìm kiếm nếu không khớp lệnh đặc biệt
  return {
    rawText,
    actionType: 'SEARCH',
    searchQuery: rawText,
    confidence: 0.7,
  };
};
