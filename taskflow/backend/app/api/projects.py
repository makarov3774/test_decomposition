import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_project_membership, require_project_owner
from app.core.database import get_db
from app.models import MemberRole, Project, ProjectMember, User
from app.schemas.project import (
    MemberInvite,
    MemberUpdate,
    ProjectCreate,
    ProjectDetail,
    ProjectMemberOut,
    ProjectOut,
    ProjectUpdate,
)
from app.services import project_service

router = APIRouter()


def _load_project(db: Session, membership: ProjectMember) -> Project:
    project = db.get(Project, membership.project_id)
    if project is None:  # pragma: no cover - гарантируется get_project_membership
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectOut]:
    return project_service.list_user_projects(db, current_user)


@router.post("/projects", response_model=ProjectDetail, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetail:
    return project_service.create_project(db, payload, current_user)


@router.get("/projects/{project_id}", response_model=ProjectDetail)
def get_project(
    project_id: uuid.UUID,
    membership: ProjectMember = Depends(get_project_membership),
    db: Session = Depends(get_db),
) -> ProjectDetail:
    return project_service.get_project_detail(db, membership)


@router.patch("/projects/{project_id}", response_model=ProjectDetail)
def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    membership: ProjectMember = Depends(require_project_owner),
    db: Session = Depends(get_db),
) -> ProjectDetail:
    project = _load_project(db, membership)
    return project_service.update_project(db, project, payload)


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: uuid.UUID,
    membership: ProjectMember = Depends(require_project_owner),
    db: Session = Depends(get_db),
) -> Response:
    project = _load_project(db, membership)
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/projects/{project_id}/members", response_model=list[ProjectMemberOut])
def list_project_members(
    project_id: uuid.UUID,
    membership: ProjectMember = Depends(get_project_membership),
    db: Session = Depends(get_db),
) -> list[ProjectMemberOut]:
    return project_service.list_members(db, project_id)


@router.post(
    "/projects/{project_id}/members",
    response_model=ProjectMemberOut,
    status_code=status.HTTP_201_CREATED,
)
def invite_project_member(
    project_id: uuid.UUID,
    payload: MemberInvite,
    membership: ProjectMember = Depends(require_project_owner),
    db: Session = Depends(get_db),
) -> ProjectMemberOut:
    project = _load_project(db, membership)
    return project_service.invite_member(db, project, payload)


@router.patch(
    "/projects/{project_id}/members/{user_id}",
    response_model=ProjectMemberOut,
)
def update_project_member(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: MemberUpdate,
    membership: ProjectMember = Depends(require_project_owner),
    db: Session = Depends(get_db),
) -> ProjectMemberOut:
    project = _load_project(db, membership)
    return project_service.update_member_role(db, project, user_id, payload)


@router.delete("/projects/{project_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_project_member(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    membership: ProjectMember = Depends(get_project_membership),
    db: Session = Depends(get_db),
) -> Response:
    if membership.role != MemberRole.OWNER and membership.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only project owner can perform this action",
        )
    project = _load_project(db, membership)
    project_service.remove_member(db, project, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
