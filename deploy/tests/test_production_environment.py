"""Exercised launch policy without starting services or reading private credentials."""

import importlib.util
from pathlib import Path
import pytest

spec = importlib.util.spec_from_file_location(
    "deployment_supervisor", Path(__file__).parents[1] / "run.py"
)
supervisor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(supervisor)


def settings():
    return dict(
        SPRING_DATASOURCE_URL="jdbc:postgresql://database.invalid/finapp?sslmode=verify-full",
        SPRING_DATASOURCE_USERNAME="app",
        SPRING_DATASOURCE_PASSWORD="synthetic-test-only-credential",
        FINAPP_INTERNAL_API_TOKEN="synthetic-token-for-test-only-123456789",
        FINAPP_ALLOWED_ORIGINS="https://finapp.example",
        SPRING_MAIL_HOST="smtp.example",
        SPRING_MAIL_USERNAME="sender",
        SPRING_MAIL_PASSWORD="test-only",
        SPRING_PROFILES_ACTIVE="production",
        FINAPP_ENV="production",
        NODE_ENV="production",
        FINAPP_SESSION_SECURE="true",
        FINAPP_DEV_SEED_USER="false",
        FINAPP_MAIL_MODE="smtp",
        SERVER_ADDRESS="127.0.0.1",
    )


def test_complete_production_policy_accepted():
    assert supervisor.validate_environment(settings()) is None


@pytest.mark.parametrize(
    "key,value",
    [
        ("SPRING_DATASOURCE_PASSWORD", "postgres"),
        ("FINAPP_INTERNAL_API_TOKEN", "short"),
        ("FINAPP_ALLOWED_ORIGINS", "http://finapp.example"),
        ("FINAPP_ALLOWED_ORIGINS", "https://user:pass@finapp.example"),
        ("FINAPP_ALLOWED_ORIGINS", "https://finapp.example/path"),
        ("FINAPP_ALLOWED_ORIGINS", "*"),
        ("FINAPP_ALLOWED_ORIGINS", "https://finapp.example,"),
        ("FINAPP_SESSION_SECURE", "false"),
        ("FINAPP_DEV_SEED_USER", "true"),
        ("FINAPP_MAIL_MODE", "console"),
        ("SERVER_ADDRESS", "0.0.0.0"),
        ("NODE_ENV", "development"),
        ("SPRING_PROFILES_ACTIVE", "local"),
        ("FINAPP_ENV", "development"),
        ("SPRING_MAIL_PASSWORD", ""),
    ],
)
def test_unsafe_production_settings_failed_closed(key, value):
    env = settings()
    env[key] = value
    assert supervisor.validate_environment(env)


def test_missing_settings_did_not_spawn_any_service(monkeypatch):
    monkeypatch.setattr(supervisor.os, "environ", {})
    monkeypatch.setattr(
        supervisor.subprocess,
        "Popen",
        lambda *a, **k: pytest.fail("Unsafe child process started"),
    )
    assert supervisor.main() == 1
