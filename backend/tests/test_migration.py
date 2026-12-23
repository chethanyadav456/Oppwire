from pathlib import Path

import sqlalchemy as sa
from alembic import command
from alembic.config import Config as AlembicConfig

from oppwire.db import make_engine


def test_0002_keeps_posts_and_swaps_devices_for_paired_extensions(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'old.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(target):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, target)

    run("0001")
    with engine.begin() as c:
        c.execute(sa.text("INSERT INTO posts (id, source, native_id, author, text, media, seen_at, extractor_version, ingested_at) "
                          "VALUES ('p1', 'x', '1', 'a', 'hello', '[]', '2026-01-01', '1', '2026-01-01')"))
        c.execute(sa.text("INSERT INTO devices (name, token_hash, created_at, revoked) VALUES ('old', 'h', '2026-01-01', 0)"))
    run("head")
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT text FROM posts")).scalar() == "hello"
        tables = set(sa.inspect(c).get_table_names())
    assert "paired_extensions" in tables and "devices" not in tables


def test_0003_adds_media_columns_and_keeps_posts(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'old.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(target):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, target)

    run("0002")
    with engine.begin() as c:
        c.execute(sa.text("INSERT INTO posts (id, source, native_id, author, text, media, seen_at, extractor_version, ingested_at) "
                          "VALUES ('p1', 'x', '1', 'a', 'hello', '[]', '2026-01-01', '1', '2026-01-01')"))
    run("head")
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT media_text, media_status, media_error, media_attempts FROM posts")).one() == (None, None, None, 0)


def test_0003_downgrade_keeps_classifications(tmp_path):
    """Rebuilding posts (alembic batch mode) would cascade-delete every classification."""
    engine = make_engine(f"sqlite:///{tmp_path / 'new.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(step, target):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            step(cfg, target)

    run(command.upgrade, "head")
    with engine.begin() as c:
        c.execute(sa.text("INSERT INTO posts (id, source, native_id, author, text, media, seen_at, extractor_version, ingested_at) "
                          "VALUES ('p1', 'x', '1', 'a', 'hello', '[]', '2026-01-01', '1', '2026-01-01')"))
        c.execute(sa.text("INSERT INTO classifications (post_id, provider, summary, category, priority, tags, confidence, created_at, is_current) "
                          "VALUES ('p1', 'builtin', 's', 'news', 2, '[]', 0.5, '2026-01-01', 1)"))
    run(command.downgrade, "0002")
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT count(*) FROM classifications")).scalar() == 1
        assert "media_text" not in {col["name"] for col in sa.inspect(c).get_columns("posts")}


def test_0004_adds_video_columns_and_downgrades(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'm.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(rev, step=command.upgrade):
        with engine.begin() as c:
            cfg.attributes["connection"] = c
            step(cfg, rev)

    run("head")
    columns = {col["name"] for col in sa.inspect(engine).get_columns("posts")}
    assert {"video_text", "video_source", "video_status", "video_error", "video_attempts"} <= columns
    run("0003", command.downgrade)
    assert "video_text" not in {col["name"] for col in sa.inspect(engine).get_columns("posts")}


def test_0005_adds_feedback_and_downgrades(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'm.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(rev, step=command.upgrade):
        with engine.begin() as c:
            cfg.attributes["connection"] = c
            step(cfg, rev)

    run("head")
    assert {"feedback", "embeddings"} <= set(sa.inspect(engine).get_table_names())
    assert "taste" in {col["name"] for col in sa.inspect(engine).get_columns("posts")}
    with engine.begin() as c:
        c.execute(sa.text("INSERT INTO posts (id, source, native_id, author, text, media, seen_at, extractor_version, ingested_at) "
                          "VALUES ('p1', 'x', '1', 'a', 'hello', '[]', '2026-01-01', '1', '2026-01-01')"))
        c.execute(sa.text("INSERT INTO classifications (post_id, provider, summary, category, priority, tags, confidence, created_at, is_current) "
                          "VALUES ('p1', 'builtin', 's', 'news', 2, '[]', 0.5, '2026-01-01', 1)"))
    run("0004", command.downgrade)
    assert not {"feedback", "embeddings"} & set(sa.inspect(engine).get_table_names())
    assert "taste" not in {col["name"] for col in sa.inspect(engine).get_columns("posts")}
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT count(*) FROM classifications")).scalar() == 1


def test_0006_adds_kind_and_downgrades(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'm.db'}")
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "oppwire" / "migrations"))

    def run(rev, step=command.upgrade):
        with engine.begin() as c:
            cfg.attributes["connection"] = c
            step(cfg, rev)

    run("head")
    assert "kind" in {col["name"] for col in sa.inspect(engine).get_columns("posts")}
    with engine.begin() as c:
        c.execute(sa.text("INSERT INTO posts (id, source, native_id, kind, author, text, media, seen_at, extractor_version, ingested_at) "
                          "VALUES ('p1', 'devfolio', '1', 'hackathon', 'a', 'hello', '[]', '2026-01-01', '1', '2026-01-01')"))
    run("0005", command.downgrade)
    assert "kind" not in {col["name"] for col in sa.inspect(engine).get_columns("posts")}
    with engine.connect() as c:
        assert c.execute(sa.text("SELECT text FROM posts")).scalar() == "hello"
