import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { MessageSquare, Send, Trash2 } from "lucide-react";

import { ApiError, del, get, post } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";
import { Spinner } from "./Spinner";
import type { Comment, ProjectDetail } from "../types";

export interface CommentsSectionProps {
  taskId: string;
  project: ProjectDetail;
  onCountChange?: (count: number) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Неизвестная ошибка";
}

function formatCommentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function CommentsSection({ taskId, project, onCountChange }: CommentsSectionProps) {
  const { user } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const onCountChangeRef = useRef(onCountChange);

  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  const loadComments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await get<Comment[]>(`/tasks/${taskId}/comments`);
      setComments(loaded);
      onCountChangeRef.current?.(loaded.length);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setComments([]);
    setBody("");
    setActionError(null);
    void loadComments();
  }, [loadComments]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const text = body.trim();
    if (!text) {
      setActionError("Введите текст комментария");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const created = await post<Comment>(`/tasks/${taskId}/comments`, { body: text });
      const nextCount = comments.length + 1;
      setComments((prev) => [...prev, created]);
      onCountChangeRef.current?.(nextCount);
      setBody("");
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (comment: Comment) => {
    setDeletingId(comment.id);
    setActionError(null);
    const previous = comments;
    const nextComments = previous.filter((item) => item.id !== comment.id);
    // Optimistic removal.
    setComments(nextComments);
    onCountChangeRef.current?.(nextComments.length);
    try {
      await del(`/comments/${comment.id}`);
    } catch (error) {
      setComments(previous);
      onCountChangeRef.current?.(previous.length);
      setActionError(errorMessage(error));
    } finally {
      setDeletingId(null);
    }
  };

  const canDelete = (comment: Comment) =>
    Boolean(user && (comment.author_id === user.id || project.role === "owner"));

  return (
    <section className="comments-section" aria-label="Комментарии">
      <div className="comments-header">
        <h3 className="comments-title">
          <MessageSquare size={16} aria-hidden="true" />
          Комментарии
          <span className="comments-count">{comments.length}</span>
        </h3>
      </div>

      {loading ? (
        <div className="comments-loader">
          <Spinner size={20} label="Загрузка комментариев…" />
        </div>
      ) : loadError ? (
        <div className="board-alert" role="alert">
          <span>Не удалось загрузить комментарии: {loadError}</span>
          <Button variant="ghost" size="sm" onClick={() => void loadComments()}>
            Повторить
          </Button>
        </div>
      ) : comments.length === 0 ? (
        <EmptyState
          title="Комментариев пока нет"
          description="Напишите первый комментарий к задаче."
          className="comments-empty"
        />
      ) : (
        <ul className="comments-list">
          {comments.map((comment) => (
            <li key={comment.id} className="comment-item">
              <Avatar
                name={comment.author?.name || "Пользователь"}
                src={comment.author?.avatar_url}
                size={32}
              />
              <div className="comment-content">
                <div className="comment-meta">
                  <span className="comment-author">
                    {comment.author?.name || "Пользователь"}
                  </span>
                  <time className="comment-date" dateTime={comment.created_at}>
                    {formatCommentDate(comment.created_at)}
                  </time>
                  {canDelete(comment) ? (
                    <button
                      type="button"
                      className="comment-delete-btn"
                      aria-label="Удалить комментарий"
                      title="Удалить комментарий"
                      disabled={deletingId === comment.id}
                      onClick={() => void handleDelete(comment)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <p className="comment-body">{comment.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {actionError ? (
        <p className="field-error" role="alert">
          {actionError}
        </p>
      ) : null}

      <form className="comment-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor={`comment-body-${taskId}`}>
          Текст комментария
        </label>
        <textarea
          id={`comment-body-${taskId}`}
          className="textarea comment-input"
          placeholder="Добавить комментарий…"
          aria-label="Текст комментария"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={2}
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={submitting}
          icon={<Send size={14} />}
        >
          Отправить
        </Button>
      </form>
    </section>
  );
}
