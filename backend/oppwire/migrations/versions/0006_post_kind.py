"""structured opportunity kind on posts

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade() -> None:
    op.add_column("posts", sa.Column("kind", sa.String(32)))
    op.create_index("ix_posts_kind", "posts", ["kind"])


def downgrade() -> None:
    op.drop_index("ix_posts_kind", table_name="posts")
    op.drop_column("posts", "kind")
