"""Бизнес-логика проектов и участников (T3)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, selectinload

from app.models import MemberRole, Project, ProjectMember, Task, User
from app.schemas.project import (
    MemberInvite,
    MemberUpdate,
    ProjectCreate,
    ProjectDetail,
    ProjectMemberOut,
    ProjectOut,
    ProjectUpdate,
)
from app.schemas.user import UserPublic


def _role_value(role: MemberRole | str) -> str:
    return role.value if isinstance(role, MemberRole) else str(role)


def member_to_out(membership: ProjectMember) -> ProjectMemberOut:
    return ProjectMemberOut(
        user=UserPublic.model_validate(membership.user),
        role=_role_value(membership.role),
        joined_at=membership.joined_at,
    )


def _load_members(db: Session, project_id: uuid.UUID) -> list[ProjectMember]:
    return list(
        db.scalars(
            select(ProjectMember)
            .options(selectinload(ProjectMember.user))
            .where(ProjectMember.project_id == project_id)
            .order_by(
                ProjectMember.joined_at.asc(),
                case((ProjectMember.role == MemberRole.OWNER, 0), else_=1),
                ProjectMember.user_id.asc(),
            )
        )
    )


def _project_detail(
    db: Session,
    project: Project,
    role: MemberRole | str,
    *,
    members: list[ProjectMember] | None = None,
) -> ProjectDetail:
    if members is None:
        members = _load_members(db, project.id)
    members_count = len(members)
    tasks_count = db.scalar(
        select(func.count(Task.id)).where(Task.project_id == project.id)
    ) or 0
    return ProjectDetail(
        id=project.id,
        name=project.name,
        description=project.description,
        color=project.color,
        owner_id=project.owner_id,
        created_at=project.created_at,
        updated_at=project.updated_at,
        role=_role_value(role),
        members_count=members_count,
        tasks_count=tasks_count,
        members=[member_to_out(member) for member in members],
    )


def list_user_projects(db: Session, user: User) -> list[ProjectOut]:
    rows = db.execute(
        select(Project, ProjectMember.role)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user.id)
        .order_by(Project.updated_at.desc(), Project.id.asc())
    ).all()
    if not rows:
        return []

    project_ids = [project.id for project, _ in rows]
    member_counts = dict(
        db.execute(
            select(ProjectMember.project_id, func.count(ProjectMember.user_id))
            .where(ProjectMember.project_id.in_(project_ids))
            .group_by(ProjectMember.project_id)
        ).all()
    )
    task_counts = dict(
        db.execute(
            select(Task.project_id, func.count(Task.id))
            .where(Task.project_id.in_(project_ids))
            .group_by(Task.project_id)
        ).all()
    )

    return [
        ProjectOut(
            id=project.id,
            name=project.name,
            description=project.description,
            color=project.color,
            owner_id=project.owner_id,
            created_at=project.created_at,
            updated_at=project.updated_at,
            role=_role_value(role),
            members_count=int(member_counts.get(project.id, 0)),
            tasks_count=int(task_counts.get(project.id, 0)),
        )
        for project, role in rows
    ]


def create_project(db: Session, payload: ProjectCreate, owner: User) -> ProjectDetail:
    project = Project(
        name=payload.name,
        description=payload.description,
        color=payload.color,
        owner_id=owner.id,
    )
    try:
        db.add(project)
        db.flush()
        membership = ProjectMember(
            project_id=project.id,
            user_id=owner.id,
            role=MemberRole.OWNER,
            user=owner,
        )
        db.add(membership)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(project)
    return _project_detail(db, project, MemberRole.OWNER)


def get_project_detail(db: Session, membership: ProjectMember) -> ProjectDetail:
    project = db.get(Project, membership.project_id)
    if project is None:  # pragma: no cover - гарантируется get_project_membership
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return _project_detail(db, project, membership.role)


def update_project(db: Session, project: Project, payload: ProjectUpdate) -> ProjectDetail:
    data = payload.model_dump(exclude_unset=True)
    if data.get("name") is not None:
        project.name = data["name"]
    if "description" in data:
        project.description = data["description"]
    if data.get("color") is not None:
        project.color = data["color"]
    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(project)
    return _project_detail(db, project, MemberRole.OWNER)


def list_members(db: Session, project_id: uuid.UUID) -> list[ProjectMemberOut]:
    return [member_to_out(member) for member in _load_members(db, project_id)]


def invite_member(
    db: Session,
    project: Project,
    payload: MemberInvite,
) -> ProjectMemberOut:
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(
        select(User).where(func.lower(func.trim(User.email)) == normalized_email)
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    existing = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == user.id,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a member",
        )

    membership = ProjectMember(
        project_id=project.id,
        user_id=user.id,
        role=MemberRole.MEMBER,
        user=user,
    )
    db.add(membership)
    db.commit()
    db.refresh(membership)
    return member_to_out(membership)


def _other_owner(
    db: Session, project_id: uuid.UUID, exclude_user_id: uuid.UUID
) -> ProjectMember | None:
    return db.scalar(
        select(ProjectMember)
        .where(
            ProjectMember.project_id == project_id,
            ProjectMember.role == MemberRole.OWNER,
            ProjectMember.user_id != exclude_user_id,
        )
        .order_by(
            ProjectMember.joined_at.asc(),
            case((ProjectMember.role == MemberRole.OWNER, 0), else_=1),
            ProjectMember.user_id.asc(),
        )
        .limit(1)
    )


def update_member_role(
    db: Session,
    project: Project,
    user_id: uuid.UUID,
    payload: MemberUpdate,
) -> ProjectMemberOut:
    membership = db.scalar(
        select(ProjectMember)
        .options(selectinload(ProjectMember.user))
        .where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == user_id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    new_role = MemberRole(payload.role)
    if membership.role == MemberRole.OWNER and new_role != MemberRole.OWNER:
        owners_count = db.scalar(
            select(func.count(ProjectMember.user_id)).where(
                ProjectMember.project_id == project.id,
                ProjectMember.role == MemberRole.OWNER,
            )
        ) or 0
        if owners_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Project must have at least one owner",
            )
        if project.owner_id == membership.user_id:
            replacement = _other_owner(db, project.id, membership.user_id)
            if replacement is not None:
                project.owner_id = replacement.user_id

    membership.role = new_role
    db.commit()
    db.refresh(membership)
    return member_to_out(membership)


def remove_member(
    db: Session,
    project: Project,
    target_user_id: uuid.UUID,
) -> None:
    membership = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == target_user_id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    if membership.role == MemberRole.OWNER:
        owners_count = db.scalar(
            select(func.count(ProjectMember.user_id)).where(
                ProjectMember.project_id == project.id,
                ProjectMember.role == MemberRole.OWNER,
            )
        ) or 0
        if owners_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Project must have at least one owner",
            )
        if project.owner_id == membership.user_id:
            replacement = _other_owner(db, project.id, membership.user_id)
            if replacement is not None:
                project.owner_id = replacement.user_id

    db.delete(membership)
    db.commit()
