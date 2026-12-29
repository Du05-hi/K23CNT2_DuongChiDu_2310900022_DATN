import React, { FormEvent } from 'react';
import { Loader2, MessageSquare, Send } from 'lucide-react';
import type { Comment } from '@/services/taskService';
import Avatar from '@/components/ui/Avatar';

interface TaskCommentsTabProps {
  comments: Comment[];
  commentText: string;
  isSubmitting: boolean;
  onCommentTextChange: (value: string) => void;
  onSubmitComment: (e: FormEvent<HTMLFormElement>) => void;
}

export const TaskCommentsTab: React.FC<TaskCommentsTabProps> = ({
  comments,
  commentText,
  isSubmitting,
  onCommentTextChange,
  onSubmitComment,
}) => {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Trao đổi ({comments.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Thảo luận tiến độ, vướng mắc hoặc phản hồi nghiệm thu
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {comments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-slate-700 space-y-1">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              Chưa có bình luận nào
            </p>
            <p className="text-xs text-slate-400">
              Hãy viết bình luận đầu tiên để trao đổi với thành viên trong dự án.
            </p>
          </div>
        ) : (
          comments.map((c) => (
            <article
              key={c.id}
              className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <Avatar src={c.author?.avatar} name={c.author?.name || 'Thành viên'} size="sm" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {c.author?.name || 'Thành viên'}
                  </span>
                  <time className="text-[11px] text-slate-400">
                    {new Date(c.createdAt).toLocaleString('vi-VN', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </time>
                </div>
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {c.content}
                </p>
              </div>
            </article>
          ))
        )}
      </div>

      <form onSubmit={onSubmitComment} className="flex flex-col sm:flex-row gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <input
          type="text"
          aria-label="Nội dung bình luận"
          value={commentText}
          onChange={(e) => onCommentTextChange(e.target.value)}
          placeholder="Nhập nội dung trao đổi..."
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={isSubmitting || !commentText.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 shrink-0"
        >
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Gửi bình luận
        </button>
      </form>
    </section>
  );
};
