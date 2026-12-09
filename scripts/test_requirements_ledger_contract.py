"""Run the real ledger gate against independent copies of the checked-in data."""

from collections import Counter
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "scripts" / "verify_requirements.py"
CATALOG = ROOT / "requirements" / "catalog.json"
SUCCESS = (
    "Requirements: 209 unique AD-F records, 57 groups, 3258 fields, 804 controls, "
    "source rows and evidence boundaries verified\n"
)


class RequirementsLedgerContract(unittest.TestCase):
    def run_checker(self, mutate=None, *, optimized=False, raw=None):
        with tempfile.TemporaryDirectory() as tmp:
            req = Path(tmp) / "requirements"
            req.mkdir()
            original = CATALOG.read_bytes()
            if raw is not None:
                (req / "catalog.json").write_bytes(raw)
            elif mutate is None:
                (req / "catalog.json").write_bytes(original)
            else:
                ledger = json.loads(original)
                mutate(ledger)
                (req / "catalog.json").write_text(
                    json.dumps(ledger, ensure_ascii=False), encoding="utf-8"
                )
            args = [sys.executable, "-I"]
            if optimized:
                args.append("-O")
            return subprocess.run(
                [*args, str(CHECKER)], cwd=tmp, capture_output=True, text=True,
                encoding="utf-8", check=False, timeout=15,
            )

    def assert_rejected(self, mutate, message):
        for optimized in (False, True):
            with self.subTest(optimized=optimized):
                result = self.run_checker(mutate, optimized=optimized)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, "")
                self.assertIn(message, result.stderr)

    def test_actual_catalog_preserves_shared_ui_and_success_output(self):
        features = json.loads(CATALOG.read_bytes())["features"]
        ui = Counter(control for f in features for control in set(f["ui_records"]))
        self.assertTrue(any(owners > 1 for owners in ui.values()))
        for optimized in (False, True):
            with self.subTest(optimized=optimized):
                result = self.run_checker(optimized=optimized)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, SUCCESS)
                self.assertEqual(result.stderr, "")

    def test_structural_failures_report_a_contract_error_without_traceback(self):
        invalid = [
            (b"[]", "ledger must be an object"),
            (b"null", "ledger must be an object"),
            (b"{}", "features must be an array"),
            (b'{"features": {}}', "features must be an array"),
            (b'{"features": null}', "features must be an array"),
            (b'{"features": [null]}', "feature 1 must be an object"),
            (b'{"features": [{}]}', "feature 1 has invalid id"),
            (b'{"features": [{"id": []}]}', "feature 1 has invalid id"),
            (b'{"features": [{"id":"AD-F-001","group":{}}]}', "AD-F-001: invalid group"),
            (b"\xff", "catalog is not valid UTF-8"),
            (b'{"features": [}', "malformed catalog JSON"),
        ]
        for raw, signature in invalid:
            for optimized in (False, True):
                with self.subTest(raw=raw, optimized=optimized):
                    result = self.run_checker(raw=raw, optimized=optimized)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertEqual(result.stderr, f"Requirements: {signature}\n")

    def test_escaped_unpaired_surrogates_in_frozen_descriptors_fail_cleanly(self):
        raw = CATALOG.read_bytes()
        for mutation in (
            lambda item: item["source_workbook"].update(name="bad\ud800"),
            lambda item: item["features"][0].update(description="bad\udc00"),
        ):
            item = json.loads(raw)
            mutation(item)
            mutated = json.dumps(item, ensure_ascii=True).encode("utf-8")
            for optimized in (False, True):
                with self.subTest(optimized=optimized):
                    result = self.run_checker(raw=mutated, optimized=optimized)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertEqual(
                        result.stderr,
                        "Requirements: invalid Unicode in frozen requirement descriptors\n",
                    )

    def test_required_fields_fail_with_specific_contract_errors(self):
        for key, value, expected in (
            ("source_row", None, "invalid workbook source row or sheet"),
            ("source_sheet", None, "invalid workbook source row or sheet"),
            ("issue", None, "AD-F-001: invalid requirement issue link"),
            ("status", [], "AD-F-001: invalid requirement status"),
            ("status", None, "AD-F-001: invalid requirement status"),
            ("product_accepted", None, "AD-F-001: inconsistent acceptance status"),
        ):
            def mutate(ledger):
                first = next(f for f in ledger["features"] if f["id"] == "AD-F-001")
                if value is None:
                    del first[key]
                else:
                    first[key] = value

            for optimized in (False, True):
                with self.subTest(key=key, value=value, optimized=optimized):
                    result = self.run_checker(mutate, optimized=optimized)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertEqual(result.stderr, f"Requirements: {expected}\n")

    def test_duplicate_json_keys_cannot_shadow_the_ledger(self):
        raw = CATALOG.read_bytes()
        for old, new, key in (
            (b'"scope": {', b'"scope": {}, "scope": {', "scope"),
            (b'"requirements": 209', b'"requirements": 0, "requirements": 209', "requirements"),
            (b'"id": "AD-F-001"', br'"i\u0064": "AD-F-999", "id": "AD-F-001"', "id"),
            (b'"product_accepted": false', b'"product_accepted": true, "product_accepted": false', "product_accepted"),
        ):
            self.assertIn(old, raw)
            for optimized in (False, True):
                with self.subTest(key=key, optimized=optimized):
                    result = self.run_checker(raw=raw.replace(old, new, 1), optimized=optimized)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(result.stdout, "")
                    self.assertIn(f'duplicate JSON key: "{key}"', result.stderr)

    def test_non_json_numbers_are_rejected_even_in_mutable_evidence(self):
        raw = CATALOG.read_bytes()
        old = b'"evidence": {'
        self.assertIn(old, raw)
        for token in (b"NaN", b"Infinity", b"-Infinity"):
            for optimized in (False, True):
                with self.subTest(token=token, optimized=optimized):
                    new = old + b'"non_json_fixture": ' + token + b','
                    result = self.run_checker(raw=raw.replace(old, new, 1), optimized=optimized)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(result.stdout, "")
                    self.assertIn("non-JSON numeric constant", result.stderr)

    def test_decoder_limits_report_a_contract_error_without_traceback(self):
        raw = CATALOG.read_bytes()
        old = b'"scope": {'
        self.assertIn(old, raw)
        # The C decoder can have a different ceiling from Python recursion.
        depth = max(12_000, sys.getrecursionlimit() + 100)
        limit_cases = [
            (b"[" * depth + b"0" + b"]" * depth,
             "catalog JSON exceeds parser nesting limit"),
        ]
        # Python versions with an integer digit cap fail inside json.loads
        # before the ledger's own shape validators can inspect the value.
        integer_limit = getattr(sys, "get_int_max_str_digits", lambda: 0)()
        if integer_limit:
            limit_cases.append((b"9" * (integer_limit + 1),
                                "catalog JSON contains an integer beyond parser limits"))
        for value, expected in limit_cases:
            source = raw.replace(old, b'"limit_fixture": ' + value + b', "scope": {', 1)
            for optimized in (False, True):
                with self.subTest(expected=expected, optimized=optimized):
                    result = self.run_checker(raw=source, optimized=optimized)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertEqual(result.stderr, f"Requirements: {expected}\n")

    def test_declared_scope_counts_match_the_validated_feature_records(self):
        for key, count, message in (
            ("requirements", 209, "inconsistent declared requirement count"),
            ("feature_groups", 57, "inconsistent declared feature-group count"),
        ):
            for wrong in (count - 1, count + 1, float(count), str(count), True, None):
                with self.subTest(key=key, wrong=repr(wrong)):
                    def mutate(ledger):
                        ledger["scope"][key] = wrong

                    self.assert_rejected(mutate, message)
            with self.subTest(key=key, missing=True):
                self.assert_rejected(lambda ledger: ledger["scope"].pop(key), message)

    def test_release_gate_count_preserves_the_roadmap_scope(self):
        message = "inconsistent declared release-gate count"
        for wrong in (0, 6, 8, 7.0, "7", True, None):
            with self.subTest(wrong=repr(wrong)):
                def mutate(ledger):
                    ledger["scope"]["release_gates"] = wrong

                self.assert_rejected(mutate, message)
        self.assert_rejected(lambda ledger: ledger["scope"].pop("release_gates"), message)

    def test_scope_object_must_exist(self):
        for value in (None, [], 209):
            with self.subTest(value=value):
                self.assert_rejected(
                    lambda ledger: ledger.update(scope=value), "invalid ledger scope"
                )
        self.assert_rejected(lambda ledger: ledger.pop("scope"), "invalid ledger scope")

    def test_feature_group_cannot_split_across_issues(self):
        def mutate(ledger):
            features = ledger["features"]
            counts = Counter(feature["group"] for feature in features)
            feature = next(f for f in features if counts[f["group"]] > 1)
            unused_number = max(int(f["issue"].rsplit("/", 1)[1]) for f in features) + 1
            feature["issue"] = f"https://github.com/yunpiao/adtr/issues/{unused_number}"

        self.assert_rejected(mutate, "feature group maps to multiple issues")

    def test_feature_issue_cannot_cover_multiple_groups(self):
        def mutate(ledger):
            features = ledger["features"]
            first = features[0]
            other_group = next(f["group"] for f in features if f["group"] != first["group"])
            for feature in features:
                if feature["group"] == other_group:
                    feature["issue"] = first["issue"]

        self.assert_rejected(mutate, "feature issue maps to multiple groups")

    def test_feature_issue_requires_canonical_number(self):
        for suffix in ("0", "013", "１２", None):
            with self.subTest(suffix=suffix):
                def mutate(ledger):
                    ledger["features"][0]["issue"] = (
                        f"https://github.com/yunpiao/adtr/issues/{suffix}"
                        if suffix is not None else None
                    )

                self.assert_rejected(mutate, "invalid requirement issue link")

    def test_duplicate_source_row_is_rejected(self):
        def mutate(ledger):
            first, second = ledger["features"][:2]
            second["source_row"] = first["source_row"]

        self.assert_rejected(mutate, "duplicate workbook source row")

    def test_fractional_source_row_is_rejected(self):
        def mutate(ledger):
            ledger["features"][0]["source_row"] += 0.5

        self.assert_rejected(mutate, "invalid workbook source row or sheet")

    def test_mapping_lists_cannot_be_replaced_by_objects_with_the_same_keys(self):
        for key in ("field_records", "ui_records"):
            with self.subTest(key=key):
                def change(ledger):
                    feature = next(f for f in ledger["features"] if f[key])
                    feature[key] = dict.fromkeys(feature[key], None)

                self.assert_rejected(change, f"{key} must be an array of record IDs")

    def test_mapping_list_types_fail_with_a_contract_error(self):
        for key in ("field_records", "ui_records"):
            for value in (None, "", [None], [{}], [False]):
                with self.subTest(key=key, value=value):
                    def change(ledger):
                        ledger["features"][0][key] = value

                    self.assert_rejected(change, f"{key} must be an array of record IDs")

    def test_duplicate_field_ownership_is_rejected(self):
        def mutate(ledger):
            first, second = [
                f for f in ledger["features"] if f["field_records"]
            ][:2]
            second["field_records"].append(first["field_records"][0])

        self.assert_rejected(mutate, "duplicate field record")

    def test_repeated_field_on_same_feature_is_rejected(self):
        def mutate(ledger):
            fields = next(f for f in ledger["features"] if f["field_records"])["field_records"]
            fields.append(fields[0])

        self.assert_rejected(mutate, "duplicate field record")

    def test_missing_field_is_rejected(self):
        def mutate(ledger):
            next(f for f in ledger["features"] if f["field_records"])["field_records"].pop()

        self.assert_rejected(mutate, "field mapping reduced")

    def test_duplicate_ui_control_on_same_feature_is_rejected(self):
        def mutate(ledger):
            controls = next(f for f in ledger["features"] if f["ui_records"])["ui_records"]
            controls.append(controls[0])

        self.assert_rejected(mutate, "duplicate UI control on feature")

    def test_source_mapping_reassignment_is_rejected_without_changing_totals(self):
        for key in ("source_row", "field_records", "ui_records"):
            with self.subTest(key=key):
                def mutate(ledger):
                    features = [f for f in ledger["features"] if f[key]]
                    first = features[0]
                    second = next(f for f in features[1:] if f[key] != first[key])
                    first[key], second[key] = second[key], first[key]

                self.assert_rejected(mutate, "frozen workbook mapping changed")

    def test_frozen_requirement_descriptors_cannot_silently_drift(self):
        for key in ("module", "name", "description", "priority"):
            with self.subTest(key=key):
                def mutate(ledger):
                    features = ledger["features"]
                    first = features[0]
                    second = next(f for f in features[1:] if f[key] != first[key])
                    first[key], second[key] = second[key], first[key]
                self.assert_rejected(mutate, "frozen requirement descriptors changed")

    def test_requirement_descriptor_shape_is_explicit(self):
        for wrong in (None, [], " "):
            with self.subTest(wrong=repr(wrong)):
                self.assert_rejected(
                    lambda ledger: ledger["features"][0].update(description=wrong),
                    "AD-F-001: invalid requirement descriptor description",
                )
        self.assert_rejected(
            lambda ledger: ledger["features"][0].pop("name"),
            "AD-F-001: invalid requirement descriptor name",
        )

    def test_alternative_workbook_name_is_rejected(self):
        self.assert_rejected(
            lambda ledger: ledger["source_workbook"].update(name="different.xlsx"),
            "frozen requirement descriptors changed",
        )

    def test_alternative_well_formed_workbook_hash_is_rejected(self):
        def mutate(ledger):
            ledger["source_workbook"]["sha256"] = "0" * 64

        self.assert_rejected(mutate, "frozen workbook mapping changed")

    def test_record_order_does_not_change_the_frozen_mapping(self):
        def mutate(ledger):
            ledger["features"].reverse()
            for feature in ledger["features"]:
                feature["field_records"].reverse()
                feature["ui_records"].reverse()

        for optimized in (False, True):
            with self.subTest(optimized=optimized):
                result = self.run_checker(mutate, optimized=optimized)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, SUCCESS)

    def test_invalid_commit_evidence_is_rejected(self):
        def mutate(ledger):
            f = next(
                f for f in ledger["features"]
                if f["status"] == "implemented_verified_slice"
            )
            f["evidence"]["commit"] = "invalid"

        self.assert_rejected(mutate, "invalid evidence commit")

    def test_evidence_requires_repository_pr_and_actions_run(self):
        cases = (
            ("pr", True, "invalid evidence PR"),
            ("pr", "https://github.com/other/adtr/pull/69", "invalid evidence PR"),
            ("ci", "pending", "invalid evidence CI run"),
            ("ci", "https://github.com/yunpiao/adtr/actions/runs/0", "invalid evidence CI run"),
        )
        for field, value, message in cases:
            with self.subTest(field=field, value=value):
                def mutate(ledger):
                    feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
                    feature["evidence"][field] = value

                self.assert_rejected(mutate, message)

    def test_verified_slice_must_name_a_remaining_gate(self):
        def mutate(ledger):
            feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
            feature["evidence"]["remaining"] = []

        self.assert_rejected(mutate, "verified slice needs remaining acceptance gates")

    def test_accepted_feature_can_have_no_remaining_gates(self):
        def mutate(ledger):
            feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
            feature["status"] = "accepted"
            feature["product_accepted"] = True
            feature["evidence"]["remaining"] = []
            ledger["scope"]["product_accepted"] = 1

        for optimized in (False, True):
            with self.subTest(optimized=optimized):
                result = self.run_checker(mutate, optimized=optimized)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, SUCCESS)
                self.assertEqual(result.stderr, "")

    def test_acceptance_requires_structured_evidence(self):
        cases = (
            ("verified", "done", "invalid verified evidence"),
            ("verified", [" "], "invalid verified evidence"),
            ("remaining", None, "invalid remaining gates"),
            ("remaining", {}, "invalid remaining gates"),
            ("remaining", ["Release not verified"], "unresolved acceptance gates"),
        )
        for field, value, message in cases:
            with self.subTest(field=field, value=value):
                def mutate(ledger):
                    feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
                    feature["status"] = "accepted"
                    feature["product_accepted"] = True
                    ledger["scope"]["product_accepted"] = 1
                    feature["evidence"]["remaining"] = []
                    feature["evidence"][field] = value

                self.assert_rejected(mutate, message)

    def test_acceptance_flags_and_count_require_exact_types(self):
        def numeric_flag(ledger):
            ledger["features"][0]["product_accepted"] = 0

        def boolean_count(ledger):
            ledger["scope"]["product_accepted"] = False

        self.assert_rejected(numeric_flag, "inconsistent acceptance status")
        self.assert_rejected(boolean_count, "inconsistent total product acceptance")

    def test_evidence_notes_require_unicode_scalars(self):
        for field, message in (
            ("verified", "invalid verified evidence"),
            ("remaining", "invalid remaining gates"),
        ):
            for note in ("done " + chr(0xD800), "done " + chr(0xDFFF)):
                for optimized in (False, True):
                    with self.subTest(field=field, note=repr(note), optimized=optimized):
                        ledger = json.loads(CATALOG.read_bytes())
                        feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
                        feature["evidence"][field] = [note]
                        raw = json.dumps(ledger, ensure_ascii=True).encode("ascii")
                        result = self.run_checker(raw=raw, optimized=optimized)
                        self.assertEqual(result.returncode, 1)
                        self.assertEqual(result.stdout, "")
                        self.assertEqual(result.stderr, f"Requirements: {feature['id']}: {message}\n")

    def test_evidence_notes_reject_formatting_only_placeholders(self):
        for field, message in (
            ("verified", "invalid verified evidence"),
            ("remaining", "invalid remaining gates"),
        ):
            for note in ("\x00", " \u200b\ufeff ", "\u200d\ufe0f\u0301", "\u202a\u202c"):
                with self.subTest(field=field, note=repr(note)):
                    def mutate(ledger):
                        feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
                        # A valid neighboring note must not mask a blank entry.
                        feature["evidence"][field] = ["Valid note", note]

                    self.assert_rejected(mutate, message)

    def test_evidence_notes_keep_valid_unicode_and_punctuation(self):
        ledger = json.loads(CATALOG.read_bytes())
        feature = next(f for f in ledger["features"] if f["status"] == "implemented_verified_slice")
        feature["evidence"]["verified"] = ["已核对 🔍 Caffè", " preserves\tline\n spacing ", "\u2067עברית\u2069", "👩\u200d💻", "—"]
        feature["evidence"]["remaining"] = ["保留 验收 e\u0301"]
        for ascii_only in (False, True):
            raw = json.dumps(ledger, ensure_ascii=ascii_only).encode("utf-8")
            for optimized in (False, True):
                with self.subTest(ascii_only=ascii_only, optimized=optimized):
                    result = self.run_checker(raw=raw, optimized=optimized)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(result.stdout, SUCCESS)
                    self.assertEqual(result.stderr, "")
