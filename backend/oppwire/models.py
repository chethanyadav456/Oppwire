from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from .db import UTCDateTime, utcnow


class Base(DeclarativeBase):
    pass


class Post(Base):
    __tablename__ = "posts"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    kind: Mapped[str | None] = mapped_column(String(32), index=True)
    native_id: Mapped[str] = mapped_column(String(256))
    author: Mapped[str] = mapped_column(String(256), default="")
    author_url: Mapped[str | None] = mapped_column(String(2048))
    text: Mapped[str] = mapped_column(Text, default="")
    media: Mapped[list] = mapped_column(JSON, default=list)
    media_text: Mapped[str | None] = mapped_column(Text)
    media_status: Mapped[str | None] = mapped_column(String(16))  # None (unread) | done | failed | skipped
    media_error: Mapped[str | None] = mapped_column(Text)
    media_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    video_text: Mapped[str | None] = mapped_column(Text)
    video_source: Mapped[str | None] = mapped_column(String(16))  # captions | speech
    video_status: Mapped[str | None] = mapped_column(String(16))  # None (unread) | done | failed | skipped
    video_error: Mapped[str | None] = mapped_column(Text)
    video_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    taste: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # learned priority shift: -1, 0 or 1
    url: Mapped[str | None] = mapped_column(String(2048))
    posted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    seen_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    extractor_version: Mapped[str] = mapped_column(String(32))
    ingested_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    __table_args__ = (Index("ix_posts_feed", "ingested_at", "id"),)


class PairedExtension(Base):
    """One row per browser profile's extension install. The UNIQUE instance id is what stops double pairing."""

    __tablename__ = "paired_extensions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extension_instance_id: Mapped[str] = mapped_column(String(64), unique=True)
    browser: Mapped[str] = mapped_column(String(32))
    profile_label: Mapped[str] = mapped_column(String(64))
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)  # NULL once unpaired
    paired_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    last_seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(String(16), default="paired")  # "paired" | "removed"
    __table_args__ = (CheckConstraint("status IN ('paired', 'removed')", name="ck_paired_extensions_status"),)


class PairingCode(Base):
    __tablename__ = "pairing_codes"
    code: Mapped[str] = mapped_column(String(6), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used: Mapped[bool] = mapped_column(Boolean, default=False)


class Classification(Base):
    """History table: exactly one row per post has is_current=True."""

    __tablename__ = "classifications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    post_id: Mapped[str] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(32))
    model: Mapped[str | None] = mapped_column(String(128))
    summary: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(16), default="noise")
    priority: Mapped[int] = mapped_column(Integer, default=1)
    deadline: Mapped[datetime | None] = mapped_column(UTCDateTime)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    error: Mapped[str | None] = mapped_column(Text)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (Index("ix_class_current", "post_id", "is_current"),)


class Feedback(Base):
    """What the user said about a post. A category here beats every classifier."""

    __tablename__ = "feedback"
    post_id: Mapped[str] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    category: Mapped[str | None] = mapped_column(String(16))
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    dismissed: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Embedding(Base):
    __tablename__ = "embeddings"
    post_id: Mapped[str] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    model: Mapped[str] = mapped_column(String(128))
    vector: Mapped[bytes] = mapped_column(LargeBinary)  # float32


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict | list | str | int | float | bool | None] = mapped_column(JSON)
