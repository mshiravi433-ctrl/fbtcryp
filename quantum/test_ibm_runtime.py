"""Offline IBM integration checks; no SDK, credentials, network or QPU required."""
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("ibm_runtime", Path(__file__).with_name("ibm_runtime.py"))
ibm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ibm)
ENV = {"IBM_QUANTUM_API_KEY": "unit-test-not-a-real-api-key", "IBM_QUANTUM_INSTANCE_CRN": "crn:v1:bluemix:public:quantum-computing:us-east:a/test-account:test-instance::"}


class IBMRuntimeTests(unittest.TestCase):
    def test_missing_key(self):
        self.assertEqual(ibm.configuration_report({})["code"], "IBM_API_KEY_MISSING")

    def test_crn_required_no_auto_selection(self):
        for value in ("", "auto", "instance-name", ENV["IBM_QUANTUM_INSTANCE_CRN"].replace("us-east", "eu-de")):
            self.assertEqual(ibm.configuration_report({**ENV, "IBM_QUANTUM_INSTANCE_CRN": value})["status"], "unavailable")

    def test_invalid_key_not_echoed(self):
        secret = "do not log this secret"
        result = ibm.configuration_report({**ENV, "IBM_QUANTUM_API_KEY": secret})
        self.assertEqual(result["code"], "IBM_API_KEY_FORMAT_INVALID")
        self.assertNotIn(secret, json.dumps(result))

    def test_default_is_offline_not_verified(self):
        result = ibm.configuration_report(ENV)
        self.assertEqual(result["status"], "configured")
        self.assertFalse(result["credentialsVerified"])
        self.assertFalse(result["freePlanVerified"])
        self.assertNotIn(ENV["IBM_QUANTUM_API_KEY"], json.dumps(result))
        self.assertNotIn(ENV["IBM_QUANTUM_INSTANCE_CRN"], json.dumps(result))

    def test_exact_sdk_arguments_and_only_metadata(self):
        calls = []
        class Service:
            def __init__(self, **kwargs):
                calls.append(kwargs)
            def backends(self, **kwargs):
                self.assertions = kwargs
                calls.append(kwargs)
                return [object()]
        result = ibm.probe_connection(ENV, Service)
        self.assertEqual(calls, [{"channel": "ibm_quantum_platform", "token": ENV["IBM_QUANTUM_API_KEY"], "instance": ENV["IBM_QUANTUM_INSTANCE_CRN"]}, {"operational": True, "simulator": False}])
        self.assertTrue(result["credentialsVerified"])
        self.assertEqual(result["backendCount"], 1)
        for key in ("qpuExecutionVerified", "financialResearchConnected", "jobSubmissionEnabled", "canExecute", "canSign", "canMoveFunds", "freePlanVerified"):
            self.assertFalse(result[key])

    def test_sdk_errors_are_redacted(self):
        def broken(**kwargs):
            print(ENV["IBM_QUANTUM_API_KEY"])
            raise RuntimeError(ENV["IBM_QUANTUM_API_KEY"])
        result = ibm.probe_connection(ENV, broken)
        self.assertEqual(result["code"], "IBM_AUTH_OR_METADATA_UNAVAILABLE")
        self.assertNotIn(ENV["IBM_QUANTUM_API_KEY"], json.dumps(result))

    def test_invalid_config_never_creates_sdk(self):
        def forbidden(**kwargs):
            self.fail("SDK must not be called")
        self.assertEqual(ibm.probe_connection({}, forbidden)["status"], "unavailable")

    def test_subprocess_timeout_is_safe(self):
        def timeout(*args, **kwargs):
            self.assertEqual(kwargs["timeout"], 25)
            self.assertNotIn("token", " ".join(args[0]))
            raise subprocess.TimeoutExpired("probe", 25)
        self.assertEqual(ibm.bounded_probe(runner=timeout)["code"], "IBM_PROBE_TIMEOUT")

    def test_child_output_is_projected_and_privileges_cannot_be_overridden(self):
        def runner(*args, **kwargs):
            return SimpleNamespace(returncode=0, stdout=json.dumps({"status": "connected", "code": "IBM_METADATA_VERIFIED_NO_JOB_SUBMITTED", "backendCount": 3, "canExecute": True, "token": ENV["IBM_QUANTUM_API_KEY"]}))
        result = ibm.bounded_probe(runner=runner)
        self.assertEqual(result["backendCount"], 3)
        self.assertFalse(result["canExecute"])
        self.assertNotIn("token", result)

    def test_bad_worker_output_is_never_returned(self):
        for raw in ("secret-sdk-output", "null", "[]", '{"code":"unknown-secret"}'):
            self.assertEqual(ibm.bounded_probe(runner=lambda *a, **k: SimpleNamespace(returncode=0, stdout=raw))["code"], "IBM_PROBE_FAILED")


if __name__ == "__main__":
    unittest.main()
