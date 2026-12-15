"""Supervise the three existing services in one free hosting instance."""

import os
import signal
import subprocess
import sys
import time
from urllib.parse import urlsplit


def validate_environment(env):
    """Rejected classroom settings before starting a public service."""
    required = (
        "SPRING_DATASOURCE_URL",
        "SPRING_DATASOURCE_USERNAME",
        "SPRING_DATASOURCE_PASSWORD",
        "FINAPP_INTERNAL_API_TOKEN",
        "FINAPP_ALLOWED_ORIGINS",
        "SPRING_MAIL_HOST",
        "SPRING_MAIL_USERNAME",
        "SPRING_MAIL_PASSWORD",
    )
    if any(not env.get(key, "").strip() for key in required):
        return "Missing production database, origin, internal-token or SMTP settings."
    if (
        env.get("SPRING_PROFILES_ACTIVE") != "production"
        or env.get("FINAPP_ENV") != "production"
    ):
        return "The hosted supervisor requires the production profile."
    if (
        env.get("NODE_ENV") != "production"
        or env.get("FINAPP_SESSION_SECURE", "").lower() != "true"
    ):
        return "Production requires secure cookies and the production gateway."
    if (
        env.get("FINAPP_DEV_SEED_USER", "").lower() != "false"
        or env.get("FINAPP_MAIL_MODE") != "smtp"
    ):
        return "Classroom seed users and console mail are not permitted in production."
    if env["SPRING_DATASOURCE_PASSWORD"].lower() in (
        "postgres",
        "password",
        "test123",
        "changeme",
    ):
        return "A non-default database credential is required."
    if len(env["FINAPP_INTERNAL_API_TOKEN"]) < 32:
        return "An internal token of at least 32 characters is required."
    for origin in env["FINAPP_ALLOWED_ORIGINS"].split(","):
        try:
            url = urlsplit(origin.strip())
            if (
                url.scheme != "https"
                or not url.hostname
                or url.username
                or url.password
                or url.path
                or url.query
                or url.fragment
            ):
                return "Allowed origins must be explicit HTTPS origins without paths or credentials."
        except ValueError:
            return "An allowed origin is malformed."
    if env.get("SERVER_ADDRESS") != "127.0.0.1":
        return "The hosted Java service must bind to loopback."
    return None


def main():
    # Retained this supervisor for the retired hosted deployment path. Local
    # development was launched through start.ps1 and did not execute this module.
    error = validate_environment(os.environ)
    if error:
        print(error, flush=True)
        return 1
    commands = [
        (
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                "5000",
            ],
            "/app/python",
        ),
        (
            [
                "java",
                "-Xms48m",
                "-Xmx192m",
                "-XX:MaxMetaspaceSize=128m",
                "-Xss512k",
                "-XX:ActiveProcessorCount=1",
                "-XX:TieredStopAtLevel=1",
                "-jar",
                "/app/finapp.jar",
            ],
            "/app",
        ),
        (["node", "--max-old-space-size=64", "express.js"], "/app/frontend"),
    ]
    children = []
    stopped = False

    def stop(_signum=None, _frame=None):
        # Propagated shutdown to every child so an exited service did not leave
        # unrelated Python, Java, or Node children running in the hosted instance.
        nonlocal stopped
        stopped = True
        for child in children:
            if child.poll() is None:
                child.terminate()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    exit_code = 0
    try:
        for command, directory in commands:
            children.append(subprocess.Popen(command, cwd=directory))
        while not stopped:
            for child in children:
                result = child.poll()
                if result is not None:
                    print(
                        "A FinApp service exited; restarting the whole instance is required.",
                        flush=True,
                    )
                    exit_code = result or 1
                    stop()
                    break
            time.sleep(0.25)
    finally:
        stop()
        for child in children:
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
