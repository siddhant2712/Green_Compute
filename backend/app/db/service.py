from typing import Optional
from sqlalchemy import inspect, text
from sqlmodel import Session, SQLModel, create_engine, select
from app.db.models import Task, TaskEvent, TaskStatus
from app.core.config import settings

engine = create_engine(
    settings.DATABASE_URL,
    connect_args={"check_same_thread": False} if settings.DATABASE_URL.startswith("sqlite") else {},
    pool_pre_ping=True,
)


def get_session():
    with Session(engine) as session:
        yield session


def init_db() -> None:
    """Create tables, then add any columns that newer code expects but an older database lacks.

    create_all() never alters existing tables, so new nullable columns are added here instead of
    needing a migration tool. Only additive changes are handled.
    """
    SQLModel.metadata.create_all(engine)
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table in SQLModel.metadata.sorted_tables:
            existing = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing:
                    continue
                col_type = column.type.compile(dialect=engine.dialect)
                conn.execute(text(f'ALTER TABLE {table.name} ADD COLUMN "{column.name}" {col_type}'))
                print(f"DB: added column {table.name}.{column.name}")


def requeue_orphaned_tasks() -> None:
    """Tasks left RUNNING by a restart or crash go back to PAUSED so the worker picks them up."""
    with Session(engine) as session:
        orphans = session.exec(select(Task).where(Task.status == TaskStatus.RUNNING)).all()
        for task in orphans:
            task.status = TaskStatus.PAUSED
            session.add(task)
        session.commit()
        if orphans:
            print(f"DB: re-queued {len(orphans)} task(s) left running by a restart")


class DBService:
    def __init__(self, session: Session):
        self.session = session

    def create_task(self, task: Task) -> Task:
        self.session.add(task)
        self.session.commit()
        self.session.refresh(task)
        return task

    def get_task(self, request_id: str) -> Optional[Task]:
        statement = select(Task).where(Task.request_id == request_id)
        return self.session.exec(statement).first()

    def log_event(self, task_id: int, event_type: str, intensity: float, region: str = "UK", message: str = None):
        event = TaskEvent(task_id=task_id, event_type=event_type, intensity=intensity, region=region, message=message)
        self.session.add(event)
        self.session.commit()
