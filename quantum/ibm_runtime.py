#!/usr/bin/env python3
"""IBM Quantum server-side credentials and opt-in metadata check.

Default: offline configuration report. --check-connection: authenticate and list
operational hardware metadata, in a bounded subprocess. NEVER submits jobs,
saves credentials, emits secrets, or turns a connectivity check into market data.
"""
from __future__ import annotations

import argparse
import contextlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

SCHEMA = "fbt.ibm-quantum-connection.v1"
# Explicit instance only; no automatic selection of an account's paid instances.
# Open Plan instances are in us-east. Region alone does NOT prove a free plan.
CRN = re.compile(r"^crn:v1:bluemix:public:quantum-computing:us-east:a/[A-Za-z0-9-]+:[A-Za-z0-9-]+::$")


class ConfigurationError(ValueError):
    pass


def credentials(environ=None):
    env = os.environ if environ is None else environ
    token = env.get("IBM_QUANTUM_API_KEY", "").strip()
    instance = env.get("IBM_QUANTUM_INSTANCE_CRN", "").strip()
    if not token:
        raise ConfigurationError("IBM_API_KEY_MISSING")
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,512}", token):
        raise ConfigurationError("IBM_API_KEY_FORMAT_INVALID")
    if not instance:
        raise ConfigurationError("IBM_INSTANCE_CRN_MISSING")
    if not CRN.fullmatch(instance):
        raise ConfigurationError("IBM_EXPLICIT_US_EAST_INSTANCE_REQUIRED")
    return token, instance


def report(status, code, **extra):
    return {
        "schema": SCHEMA, "status": status, "code": code,
        "credentialsVerified": False, "qpuExecutionVerified": False,
        "freePlanVerified": False, "jobSubmissionEnabled": False,
        "financialResearchConnected": False,
        "canExecute": False, "canSign": False, "canMoveFunds": False,
        **extra,
    }


def configuration_report(environ=None):
    try:
        credentials(environ)
    except ConfigurationError as error:
        return report("unavailable", str(error))
    return report("configured", "IBM_CREDENTIALS_NOT_CHECKED")


def probe_connection(environ=None, service_factory=None):
    """Metadata only. Injection is for offline tests, never user-provided URLs."""
    try:
        token, instance = credentials(environ)
    except ConfigurationError as error:
        return report("unavailable", str(error))
    # Suppress SDK output/errors: third-party exceptions may contain credentials.
    with open(os.devnull, "w") as sink, contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
        try:
            if service_factory is None:
                from qiskit_ibm_runtime import QiskitRuntimeService
                service_factory = QiskitRuntimeService
            service = service_factory(channel="ibm_quantum_platform", token=token, instance=instance)
            backends = service.backends(operational=True, simulator=False)
            count = len(backends)
        except ImportError:
            return report("unavailable", "IBM_SDK_NOT_INSTALLED")
        except Exception:
            return report("unavailable", "IBM_AUTH_OR_METADATA_UNAVAILABLE")
    return report("connected", "IBM_METADATA_VERIFIED_NO_JOB_SUBMITTED", credentialsVerified=True, backendCount=count)


def bounded_probe(timeout=25, runner=subprocess.run):
    try:
        child = runner(
            [sys.executable, str(Path(__file__).resolve()), "--metadata-worker"],
            env=dict(os.environ), capture_output=True, text=True,
            timeout=timeout, check=False,
        )
        if child.returncode != 0:
            return report("unavailable", "IBM_PROBE_FAILED")
        result = json.loads(child.stdout)
        # Project only expected primitives; never return raw stdout or stderr.
        allowed_codes = {"IBM_API_KEY_MISSING", "IBM_API_KEY_FORMAT_INVALID", "IBM_INSTANCE_CRN_MISSING", "IBM_EXPLICIT_US_EAST_INSTANCE_REQUIRED", "IBM_SDK_NOT_INSTALLED", "IBM_AUTH_OR_METADATA_UNAVAILABLE"}
        code = result.get("code")
        if code in allowed_codes:
            return report("unavailable", code)
        if code == "IBM_METADATA_VERIFIED_NO_JOB_SUBMITTED" and result.get("status") == "connected" and type(result.get("backendCount")) is int and 0 <= result["backendCount"] < 10000:
            return report("connected", code, credentialsVerified=True, backendCount=result["backendCount"])
        return report("unavailable", "IBM_PROBE_FAILED")
    except subprocess.TimeoutExpired:
        return report("unavailable", "IBM_PROBE_TIMEOUT")
    except (OSError, ValueError, TypeError, AttributeError):
        return report("unavailable", "IBM_PROBE_FAILED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check-connection", action="store_true", help="IBM authentication/metadata only; no QPU jobs")
    mode.add_argument("--metadata-worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.metadata_worker:
        result = probe_connection()
    elif args.check_connection:
        result = configuration_report()
        if result["status"] == "configured":
            result = bounded_probe()
    else:
        result = configuration_report()
    print(json.dumps(result))
    return 0 if result["status"] in {"configured", "connected"} else 1


if __name__ == "__main__":
    raise SystemExit(main())
