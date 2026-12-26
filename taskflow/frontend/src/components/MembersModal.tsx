import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { LogOut, Trash2, UserPlus } from "lucide-react";

import { ApiError, del, get, patch, post } from "../api/client";
import type { ProjectMember, ProjectRole } from "../types";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { Modal } from "./Modal";
import { Spinner } from "./Spinner";

export interface MembersModalProps {
  open: boolean;
  projectId: string | null;
  projectName?: string;
  currentUserId?: string | null;
  currentUserRole?: ProjectRole | string;
  onClose: () => void;
  onChanged?: () => void;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return "Пользователь не найден";
    if (error.status === 409) return "Пользователь уже является участником проекта";
    if (error.status === 403) return "Недостаточно прав для этого действия";
    if (error.status === 400 && error.message) return error.message;
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function MembersModal({
  open,
  projectId,
  projectName,
  currentUserId,
  currentUserRole,
  onClose,
  onChanged,
}: MembersModalProps) {
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    | { type: "remove"; userId: string; name: string }
    | { type: "leave" }
    | null
  >(null);

  const loadMembers = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await get<ProjectMember[]>(`/projects/${projectId}/members`);
      setMembers(data);
    } catch (error) {
      setLoadError(errorMessage(error, "Не удалось загрузить участников"));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    setInviteEmail("");
    setInviteError(null);
    setActionError(null);
    setConfirm(null);
    setMembers([]);
    void loadMembers();
  }, [open, projectId, loadMembers]);

  const currentMembership = useMemo(
    () => members.find((member) => member.user.id === currentUserId),
    [members, currentUserId],
  );

  const isOwner =
    currentUserRole !== undefined
      ? currentUserRole === "owner"
      : currentMembership?.role === "owner";

  const ownersCount = useMemo(
    () => members.filter((member) => member.role === "owner").length,
    [members],
  );

  const isLastOwner = Boolean(
    currentMembership?.role === "owner" && ownersCount <= 1,
  );

  async function handleInvite(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    const email = inviteEmail.trim();
    if (!email) {
      setInviteError("Введите email пользователя");
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setInviteError("Введите корректный email");
      return;
    }
    setInviting(true);
    setInviteError(null);
    try {
      await post<ProjectMember>(`/projects/${projectId}/members`, {
        email,
        role: "member",
      });
      setInviteEmail("");
      await loadMembers();
      onChanged?.();
    } catch (error) {
      setInviteError(errorMessage(error, "Не удалось пригласить участника"));
    } finally {
      setInviting(false);
    }
  }

  async function handleRoleChange(member: ProjectMember, role: ProjectRole) {
    if (!projectId) return;
    const key = `role:${member.user.id}`;
    setBusyKey(key);
    setActionError(null);
    try {
      await patch<ProjectMember>(
        `/projects/${projectId}/members/${member.user.id}`,
        { role },
      );
      await loadMembers();
      onChanged?.();
    } catch (error) {
      setActionError(errorMessage(error, "Не удалось изменить роль"));
      await loadMembers();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(userId: string) {
    if (!projectId) return;
    setBusyKey(`remove:${userId}`);
    setActionError(null);
    try {
      await del(`/projects/${projectId}/members/${userId}`);
      setConfirm(null);
      await loadMembers();
      onChanged?.();
    } catch (error) {
      setActionError(errorMessage(error, "Не удалось удалить участника"));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLeave() {
    if (!projectId || !currentUserId) return;
    setBusyKey(`leave:${currentUserId}`);
    setActionError(null);
    try {
      await del(`/projects/${projectId}/members/${currentUserId}`);
      setConfirm(null);
      onChanged?.();
      onClose();
    } catch (error) {
      setActionError(errorMessage(error, "Не удалось выйти из проекта"));
      await loadMembers();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Участники"
      size="md"
      className="members-modal"
    >
      <div className="members-modal-body">
        {projectName ? (
          <p className="muted text-sm members-project-name">Проект: {projectName}</p>
        ) : null}

        {isOwner ? (
          <form className="members-invite" onSubmit={handleInvite}>
            <div className="field grow">
              <label className="label" htmlFor="members-invite-email">
                Пригласить участника
              </label>
              <input
                id="members-invite-email"
                className="input"
                type="email"
                placeholder="user@example.com"
                value={inviteEmail}
                onChange={(event) => {
                  setInviteEmail(event.target.value);
                  if (inviteError) setInviteError(null);
                }}
                disabled={inviting}
                autoFocus
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              loading={inviting}
              icon={<UserPlus size={16} />}
              className="members-invite-btn"
            >
              Пригласить
            </Button>
          </form>
        ) : null}
        {inviteError ? (
          <p className="field-error" role="alert">
            {inviteError}
          </p>
        ) : null}

        {actionError ? (
          <p className="field-error" role="alert">
            {actionError}
          </p>
        ) : null}

        {loading && members.length === 0 ? (
          <div className="members-loading">
            <Spinner label="Загрузка участников…" />
          </div>
        ) : null}

        {loadError ? (
          <div className="members-error">
            <p className="field-error" role="alert">
              {loadError}
            </p>
            <Button variant="secondary" size="sm" onClick={() => void loadMembers()}>
              Повторить
            </Button>
          </div>
        ) : null}

        {!loading && !loadError && members.length === 0 ? (
          <p className="muted members-empty">В проекте пока нет участников.</p>
        ) : null}

        {members.length > 0 ? (
          <ul className="members-list">
            {members.map((member) => {
              const isSelf = member.user.id === currentUserId;
              const rowBusy =
                busyKey === `role:${member.user.id}` ||
                busyKey === `remove:${member.user.id}` ||
                busyKey === `leave:${member.user.id}`;
              const confirmingRemove =
                confirm?.type === "remove" && confirm.userId === member.user.id;
              return (
                <li key={member.user.id} className="members-row">
                  <Avatar
                    name={member.user.name}
                    src={member.user.avatar_url}
                    size={38}
                  />
                  <div className="members-info grow">
                    <div className="members-name">
                      {member.user.name}
                      {isSelf ? <span className="chip">Вы</span> : null}
                    </div>
                    <div className="members-email muted text-sm">
                      {member.user.email}
                    </div>
                  </div>

                  {isOwner ? (
                    <select
                      className="select members-role-select"
                      aria-label={`Роль ${member.user.name}`}
                      value={member.role}
                      disabled={rowBusy}
                      onChange={(event) =>
                        void handleRoleChange(
                          member,
                          event.target.value as ProjectRole,
                        )
                      }
                    >
                      <option value="owner">Владелец</option>
                      <option value="member">Участник</option>
                    </select>
                  ) : (
                    <span className="badge">
                      {member.role === "owner" ? "Владелец" : "Участник"}
                    </span>
                  )}

                  {isOwner && !isSelf ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="members-remove-btn"
                      aria-label={`Удалить ${member.user.name}`}
                      disabled={rowBusy}
                      icon={<Trash2 size={15} />}
                      onClick={() =>
                        setConfirm({
                          type: "remove",
                          userId: member.user.id,
                          name: member.user.name,
                        })
                      }
                    />
                  ) : null}

                  {confirmingRemove ? (
                    <div className="members-confirm" role="group">
                      <span className="text-sm">
                        Удалить {member.user.name}?
                      </span>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={busyKey === `remove:${member.user.id}`}
                        onClick={() => void handleRemove(member.user.id)}
                      >
                        Подтвердить
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirm(null)}
                      >
                        Отмена
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {currentUserId && currentMembership ? (
          <div className="members-footer">
            {confirm?.type === "leave" ? (
              <div className="members-confirm" role="group">
                <span className="text-sm">Выйти из проекта?</span>
                <Button
                  variant="danger"
                  size="sm"
                  loading={busyKey === `leave:${currentUserId}`}
                  onClick={() => void handleLeave()}
                >
                  Подтвердить выход
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirm(null)}
                >
                  Отмена
                </Button>
              </div>
            ) : (
              <div className="stack">
                <Button
                  variant="secondary"
                  icon={<LogOut size={15} />}
                  disabled={isLastOwner}
                  onClick={() => setConfirm({ type: "leave" })}
                >
                  Выйти из проекта
                </Button>
                {isLastOwner ? (
                  <span className="field-hint">
                    Нельзя выйти: вы последний владелец проекта.
                  </span>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
