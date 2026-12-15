import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic,
  MicOff,
  Sparkles,
  X,
  Send,
  CalendarCheck,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Clock,
  Flame,
  ArrowRight,
  Filter,
  FileText,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient, unwrap } from '@/services/apiClient';
import { playSuccessSound, processVoiceIntent, type ParsedVoiceCommand } from './voiceCommandUtils';

export interface VoiceCommandModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExecuteCommand: (command: ParsedVoiceCommand) => void;
  title?: string;
  placeholder?: string;
}

export const VoiceCommandModal: React.FC<VoiceCommandModalProps> = ({
  isOpen,
  onClose,
  onExecuteCommand,
  title = 'AI Voice Command Thông Minh',
  placeholder = 'Đang lắng nghe giọng nói tiếng Việt của bạn...',
}) => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isSupported, setIsSupported] = useState(true);
  const [previewCommand, setPreviewCommand] = useState<ParsedVoiceCommand | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);

  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef('');
  const countdownIntervalRef = useRef<any>(null);
  const autoExecuteTimeoutRef = useRef<any>(null);
  const isExecutingRef = useRef(false); // Khóa chống lặp (Mutex Lock) ngăn gọi hàm 2 lần

  // Dừng mọi bộ đếm
  const clearTimers = useCallback(() => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (autoExecuteTimeoutRef.current) {
      clearTimeout(autoExecuteTimeoutRef.current);
      autoExecuteTimeoutRef.current = null;
    }
    setCountdown(null);
  }, []);

  // Thực thi lệnh cuối cùng (Khóa Mutex Lock chống gọi hàm 2 lần)
  const executeFinal = useCallback(async (cmd: ParsedVoiceCommand) => {
    if (isExecutingRef.current) return;
    isExecutingRef.current = true;

    clearTimers();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }

    let finalCmd = cmd;
    if (cmd.actionType === 'CREATE_TASK' && (cmd.confidence ?? 1) < 0.9) {
      try {
        const res = await apiClient.post('/calendar/voice-parse', { text: cmd.rawText });
        const aiData = unwrap<any>(res);
        if (aiData && aiData.intent === 'CREATE_TASK' && aiData.data?.title) {
          finalCmd = {
            rawText: cmd.rawText,
            actionType: 'CREATE_TASK',
            confidence: aiData.confidence || 0.95,
            targetDate: aiData.data.date || cmd.taskData?.date || '2026-10-29',
            taskData: {
              title: aiData.data.title,
              date: aiData.data.date || cmd.taskData?.date || '2026-10-29',
              time: aiData.data.time || cmd.taskData?.time || '09:00',
              deadline: aiData.data.deadline || cmd.taskData?.deadline,
              dueDate: aiData.data.deadline || cmd.taskData?.deadline,
              priority: aiData.data.priority || cmd.taskData?.priority || 'MEDIUM',
            },
          };
        }
      } catch {
        // Fallback dùng local command
      }
    }

    if (finalCmd.actionType === 'CREATE_TASK') {
      playSuccessSound();
    }

    onExecuteCommand(finalCmd);
    onClose();

    setTimeout(() => {
      isExecutingRef.current = false;
    }, 1500);
  }, [clearTimers, onClose, onExecuteCommand]);

  // Bắt đầu đếm lùi 1.5 giây và tự động thực thi
  const startCountdownExecution = useCallback((cmdToExecute: ParsedVoiceCommand) => {
    if (isExecutingRef.current) return;
    clearTimers();
    let timeLeft = 1.5;
    setCountdown(timeLeft);

    countdownIntervalRef.current = setInterval(() => {
      timeLeft = Math.max(0, Math.round((timeLeft - 0.1) * 10) / 10);
      setCountdown(timeLeft);

      if (timeLeft <= 0) {
        clearTimers();
        executeFinal(cmdToExecute);
      }
    }, 100);
  }, [clearTimers, executeFinal]);

  // Khởi tạo Web Speech API
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setIsSupported(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: any) => {
      let currentTranscript = '';
      let hasFinal = false;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        currentTranscript += event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          hasFinal = true;
        }
      }

      if (currentTranscript.trim()) {
        const text = currentTranscript.trim();
        setTranscript(text);
        transcriptRef.current = text;

        // Phân tích ý định ngay thời gian thực (Interim NLP preview)
        const parsed = processVoiceIntent(text);
        setPreviewCommand(parsed);

        // Chuẩn bị đếm lùi 1.5 giây để thực thi tự động khi người dùng ngừng nói
        clearTimers();
        const triggerDelay = hasFinal ? 700 : 1200;

        autoExecuteTimeoutRef.current = setTimeout(() => {
          startCountdownExecution(parsed);
        }, triggerDelay);
      }
    };

    recognition.onspeechend = () => {
      if (isExecutingRef.current) return;
      const text = transcriptRef.current?.trim();
      if (text) {
        const parsed = processVoiceIntent(text);
        setPreviewCommand(parsed);
        clearTimers();
        startCountdownExecution(parsed);
      }
    };

    recognition.onerror = (event: any) => {
      console.warn('SpeechRecognition error:', event.error);
      if (event.error === 'not-allowed') {
        toast.error('Vui lòng cấp quyền Micro trên trình duyệt để sử dụng giọng nói.');
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      if (isExecutingRef.current) return;
      const text = transcriptRef.current?.trim();
      if (text && !countdownIntervalRef.current) {
        const parsed = processVoiceIntent(text);
        setPreviewCommand(parsed);
        startCountdownExecution(parsed);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      clearTimers();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [clearTimers, startCountdownExecution]);

  // Tự động bật micro khi mở modal
  useEffect(() => {
    if (isOpen && isSupported && recognitionRef.current) {
      isExecutingRef.current = false;
      setTranscript('');
      transcriptRef.current = '';
      setPreviewCommand(null);
      clearTimers();
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (err) {
        console.warn('Lỗi bật micro:', err);
      }
    } else if (!isOpen) {
      clearTimers();
      isExecutingRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        setIsListening(false);
      }
    }
  }, [clearTimers, isOpen, isSupported]);

  const toggleListening = () => {
    if (!recognitionRef.current) return;
    if (isListening) {
      clearTimers();
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      setTranscript('');
      transcriptRef.current = '';
      setPreviewCommand(null);
      clearTimers();
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (e) {
        console.warn('Lỗi micro:', e);
      }
    }
  };

  const handleManualExecute = () => {
    if (isExecutingRef.current) return;
    if (!transcript.trim()) {
      toast.error('Chưa nhận diện được giọng nói. Vui lòng nói vào micro.');
      return;
    }
    const cmd = previewCommand || processVoiceIntent(transcript);
    executeFinal(cmd);
  };

  const handleCancelCountdown = () => {
    clearTimers();
    toast('Đã dừng đếm lùi tự động. Bạn có thể nói tiếp hoặc bấm "Thực Thi Ngay".', {
      icon: '⏸️',
    });
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-tr from-rose-500 via-purple-600 to-indigo-600 text-white shadow-md shadow-purple-500/20">
              <Sparkles className="w-5 h-5 animate-spin-slow" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <span>{title}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 uppercase tracking-wider">
                  vi-VN NLP PRO
                </span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Phân tích thông minh ngày (VD: ngày 29), giờ, mức ưu tiên & tóm tắt lịch trình
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5">
          {!isSupported ? (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>
                Trình duyệt chưa hỗ trợ Web Speech API. Vui lòng sử dụng Google Chrome hoặc Microsoft Edge để trải nghiệm giọng nói AI.
              </span>
            </div>
          ) : (
            <>
              {/* Visualizer & Microphone Center */}
              <div className="flex flex-col items-center justify-center py-2">
                <div className="relative mb-5">
                  {isListening && (
                    <>
                      <div className="absolute inset-0 rounded-full bg-rose-500/25 animate-ping" />
                      <div className="absolute -inset-3 rounded-full bg-purple-500/20 animate-pulse" />
                    </>
                  )}

                  <button
                    type="button"
                    onClick={toggleListening}
                    className={`relative z-10 flex h-20 w-20 items-center justify-center rounded-full text-white shadow-xl transition-all duration-300 cursor-pointer ${
                      isListening
                        ? 'bg-gradient-to-tr from-rose-500 via-rose-600 to-purple-600 shadow-rose-500/30 scale-105 ring-4 ring-rose-400/30'
                        : 'bg-gradient-to-tr from-indigo-600 to-purple-600 hover:scale-105 shadow-indigo-600/30'
                    }`}
                    title={isListening ? 'Bấm để tạm dừng' : 'Bấm để bật Micro'}
                  >
                    {isListening ? (
                      <Mic className="w-8 h-8 animate-pulse text-white" />
                    ) : (
                      <MicOff className="w-8 h-8 text-white/80" />
                    )}
                  </button>
                </div>

                {/* Animated Audio Waveform */}
                <div className="flex items-center gap-1.5 h-6 mb-2">
                  {[0.4, 0.9, 1.3, 0.8, 0.5, 1.1, 0.6].map((scale, idx) => (
                    <motion.span
                      key={idx}
                      animate={
                        isListening
                          ? {
                              scaleY: [0.3, scale * 1.5, 0.3],
                              opacity: [0.5, 1, 0.5],
                            }
                          : { scaleY: 0.2, opacity: 0.3 }
                      }
                      transition={{
                        repeat: Infinity,
                        duration: 0.5 + idx * 0.1,
                        ease: 'easeInOut',
                      }}
                      className="w-1.5 h-5 bg-gradient-to-t from-rose-500 to-purple-600 rounded-full origin-bottom"
                    />
                  ))}
                </div>

                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {isListening ? '🎙️ Đang lắng nghe giọng nói tiếng Việt...' : '⏸️ Micro đang tạm dừng. Bấm nút để tiếp tục nói.'}
                </p>
              </div>

              {/* Transcript Display Box */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 min-h-[75px] flex flex-col justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Nội dung nhận diện thời gian thực (Interim Results):
                </span>
                <p className="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed">
                  {transcript ? (
                    `"${transcript}"`
                  ) : (
                    <span className="text-slate-400 italic text-xs">{placeholder}</span>
                  )}
                </p>
              </div>

              {/* GIAO DIỆN PHẢN HỒI THỜI GIAN THỰC (PREVIEW CARD & COUNTDOWN) */}
              <AnimatePresence>
                {previewCommand && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.98 }}
                    className="overflow-hidden rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-br from-indigo-50/80 via-purple-50/40 to-white dark:from-indigo-950/40 dark:via-purple-950/20 dark:to-slate-900 p-4 shadow-sm"
                  >
                    {/* Thẻ xem trước: CREATE_TASK */}
                    {previewCommand.actionType === 'CREATE_TASK' && previewCommand.taskData && (
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-emerald-500 text-white shadow-sm">
                              <CalendarCheck className="w-4 h-4" />
                            </div>
                            <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wide">
                              Phát hiện: Thêm lịch hẹn mới
                            </span>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              previewCommand.taskData.priority === 'URGENT'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                : previewCommand.taskData.priority === 'HIGH'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                            }`}
                          >
                            {previewCommand.taskData.priority === 'URGENT'
                              ? '🔥 Khẩn cấp'
                              : previewCommand.taskData.priority === 'HIGH'
                              ? '⚡ Mức cao'
                              : 'Ưu tiên thường'}
                          </span>
                        </div>

                        {/* Chi tiết việc bóc tách */}
                        <div className="bg-white/80 dark:bg-slate-900/80 rounded-xl p-3 border border-indigo-100 dark:border-indigo-900/40 space-y-1.5">
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                            👉 Việc: <span className="text-indigo-600 dark:text-indigo-400">"{previewCommand.taskData.title}"</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 font-medium">
                            <span className="flex items-center gap-1">
                              📅 Ngày: <strong className="text-slate-900 dark:text-white">{previewCommand.taskData.date}</strong>
                            </span>
                            <span className="flex items-center gap-1">
                              ⏰ Lúc: <strong className="text-slate-900 dark:text-white">{previewCommand.taskData.time}</strong>
                            </span>
                          </div>
                        </div>

                        {/* Countdown bar */}
                        {countdown !== null && (
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                              <span className="flex items-center gap-1 animate-pulse">
                                <Sparkles className="w-3.5 h-3.5" />
                                Tự động thêm công việc sau {countdown}s...
                              </span>
                              <button
                                type="button"
                                onClick={handleCancelCountdown}
                                className="text-rose-500 hover:text-rose-600 hover:underline cursor-pointer"
                              >
                                Hủy đếm lùi
                              </button>
                            </div>
                            <div className="w-full bg-indigo-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-rose-500 to-indigo-600 h-full transition-all duration-100"
                                style={{ width: `${(countdown / 1.5) * 100}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Thẻ xem trước: SUMMARY_DATE hoặc SUMMARY */}
                    {(previewCommand.actionType === 'SUMMARY_DATE' || previewCommand.actionType === 'SUMMARY') && (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-purple-500 text-white shadow-sm">
                            <FileText className="w-4 h-4" />
                          </div>
                          <span className="text-xs font-black text-purple-600 dark:text-purple-400 uppercase tracking-wide">
                            {previewCommand.actionType === 'SUMMARY_DATE'
                              ? `Phát hiện: Tóm tắt lịch trình ngày ${previewCommand.targetDate}`
                              : 'Phát hiện: Tóm tắt & Báo cáo Lịch trình AI'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {previewCommand.targetDate
                            ? `Hệ thống sẽ tổng hợp danh sách công việc ngày ${previewCommand.targetDate} và phát giọng đọc AI chi tiết.`
                            : 'Hệ thống sẽ tổng hợp danh sách việc hoàn thành, sắp đến hạn và đọc phản hồi bằng giọng nói tiếng Việt.'}
                        </p>
                        {countdown !== null && (
                          <div className="text-[11px] font-bold text-purple-600 dark:text-purple-300 flex items-center justify-between pt-1">
                            <span>Tự động kích hoạt sau {countdown}s...</span>
                            <button
                              type="button"
                              onClick={handleCancelCountdown}
                              className="text-rose-500 hover:underline cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Thẻ xem trước: SEARCH / FILTER */}
                    {previewCommand.actionType === 'SEARCH' && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-blue-500 text-white shadow-sm">
                            <Filter className="w-4 h-4" />
                          </div>
                          <span className="text-xs font-black text-blue-600 dark:text-blue-400 uppercase tracking-wide">
                            Phát hiện: Lọc & Tìm kiếm Lịch biểu
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Bộ lọc: <strong>{previewCommand.filterTarget || 'Tất Cả'}</strong> • Từ khóa: "
                          <strong>{previewCommand.searchQuery || previewCommand.rawText}</strong>"
                        </p>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Mẫu lệnh thử nhanh (Click để thử ngay) */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  Mẫu lệnh thử nhanh (Bấm để test ngay):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'tóm tắt công việc ngày 29',
                    'ngày 29 có việc gì',
                    'thêm vào ngày 29 nộp bài lúc 21:10',
                    'tạo việc kiểm tra báo cáo vào ngày mai lúc 15:00',
                    'tìm các việc quá hạn',
                  ].map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        if (isExecutingRef.current) return;
                        setTranscript(sample);
                        transcriptRef.current = sample;
                        const parsed = processVoiceIntent(sample);
                        setPreviewCommand(parsed);
                        startCountdownExecution(parsed);
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-slate-800 dark:hover:bg-indigo-950/60 dark:text-slate-300 transition text-left cursor-pointer border border-slate-200/60 dark:border-slate-700/60"
                    >
                      🗣️ {sample}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Đóng
          </button>

          <div className="flex items-center gap-2">
            {countdown !== null && (
              <button
                type="button"
                onClick={handleCancelCountdown}
                className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                Tạm dừng
              </button>
            )}

            <button
              type="button"
              onClick={handleManualExecute}
              disabled={!transcript.trim()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 via-purple-600 to-indigo-600 hover:opacity-95 text-white text-xs font-bold shadow-md shadow-purple-500/25 transition disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Thực Thi Ngay</span>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default VoiceCommandModal;
