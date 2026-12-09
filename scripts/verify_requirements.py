"""Fail CI if the complete 209-feature source mapping is reduced or duplicated."""
import hashlib
import json
from pathlib import Path
import re
import unicodedata


def require(valid, message):
    # This gate must be identical when Python is run with optimization.
    if not valid:
        raise SystemExit(f"Requirements: {message}")


REPO_URL = "https://github.com/yunpiao/adtr"
ISSUE_URL = re.compile(re.escape(REPO_URL) + r"/issues/[1-9][0-9]*")
PR_URL = re.compile(re.escape(REPO_URL) + r"/pull/[1-9][0-9]*")
CI_URL = re.compile(re.escape(REPO_URL) + r"/actions/runs/[1-9][0-9]*")
COMMIT_SHA = re.compile(r"[a-f0-9]{40}")
# G01 through G07 are separate roadmap gates, not business feature groups.
ROADMAP_RELEASE_GATE_COUNT = 7
FROZEN_MAPPING_SHA256 = "8cd9614e1d158721da653d99252c7d742f054563a5e05eaa9d17a9f650c129ec"

# Preserve the checked-in workbook descriptors separately from delivery evidence.
DESCRIPTOR_KEYS = ("module", "name", "description", "priority")
FROZEN_DESCRIPTORS_SHA256 = "0fe2be3db640b08830d00ca2b7e1c549eecdfaf0bfe9cfde21eadcfdefab082b"


def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def clean_notes(value):
    # Reject formatting-only notes without changing meaningful Unicode.
    # Escaped isolated surrogates are invalid anywhere in an evidence note.
    return isinstance(value, list) and all(
        isinstance(note, str)
        and not re.search(r"[\ud800-\udfff]", note)
        and any(unicodedata.category(char)[0] in "LNPS" for char in note)
        for note in value
    )


def canonical_sha256(value, context):
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    try:
        encoded = text.encode("utf-8")
    except UnicodeEncodeError:
        raise SystemExit(f"Requirements: invalid Unicode in {context}") from None
    return hashlib.sha256(encoded).hexdigest()


def frozen_mapping_sha256(workbook_sha, features):
    """Bind relationships, not JSON formatting or mutable acceptance evidence."""
    rows = sorted(
        [
            f["id"], f["group"], f["issue"], f["source_sheet"], f["source_row"],
            sorted(f["field_records"]), sorted(f["ui_records"]),
        ]
        for f in features
    )
    return canonical_sha256([workbook_sha, rows], "frozen workbook mapping")


def check_descriptors(workbook, features):
    name = workbook.get("name")
    require(isinstance(name, str) and name.strip(), "invalid workbook name")
    rows = []
    for f in features:
        row = [f["id"]]
        for key in DESCRIPTOR_KEYS:
            value = f.get(key)
            require(
                isinstance(value, str) and value.strip(),
                f"{f['id']}: invalid requirement descriptor {key}",
            )
            row.append(value)
        rows.append(row)
    require(
        canonical_sha256([name, sorted(rows)], "frozen requirement descriptors")
        == FROZEN_DESCRIPTORS_SHA256,
        "frozen requirement descriptors changed",
    )


def check_evidence(feature):
    requirement = feature["id"]
    evidence = feature.get("evidence")
    require(isinstance(evidence, dict), f"{requirement}: missing implementation evidence")
    require(matches(COMMIT_SHA, evidence.get("commit")), f"{requirement}: invalid evidence commit")
    require(matches(PR_URL, evidence.get("pr")), f"{requirement}: invalid evidence PR")
    require(matches(CI_URL, evidence.get("ci")), f"{requirement}: invalid evidence CI run")
    verified = evidence.get("verified")
    require(clean_notes(verified) and bool(verified), f"{requirement}: invalid verified evidence")
    remaining = evidence.get("remaining")
    require(clean_notes(remaining), f"{requirement}: invalid remaining gates")
    if feature["product_accepted"]:
        require(not remaining, f"{requirement}: unresolved acceptance gates")
    else:
        require(bool(remaining), f"{requirement}: verified slice needs remaining acceptance gates")


def distinct_json_object(pairs):
    result = {}
    for key, value in pairs:
        # Python otherwise silently keeps the last value, including when an
        # escaped key decodes to the same string as a literal key.
        if key in result:
            raise SystemExit(f"Requirements: duplicate JSON key: {json.dumps(key)}")
        result[key] = value
    return result


def reject_non_json_constant(token):
    raise SystemExit(f"Requirements: non-JSON numeric constant: {token}")


def main():
    try:
        ledger = json.loads(
            Path("requirements/catalog.json").read_text(encoding="utf-8"),
            object_pairs_hook=distinct_json_object,
            parse_constant=reject_non_json_constant,
        )
    except UnicodeDecodeError:
        raise SystemExit("Requirements: catalog is not valid UTF-8") from None
    except json.JSONDecodeError:
        raise SystemExit("Requirements: malformed catalog JSON") from None
    except RecursionError:
        raise SystemExit("Requirements: catalog JSON exceeds parser nesting limit") from None
    except ValueError:
        # The standard decoder can raise plain ValueError for oversized integers.
        raise SystemExit("Requirements: catalog JSON contains an integer beyond parser limits") from None

    require(isinstance(ledger, dict), "ledger must be an object")
    features = ledger.get("features")
    require(isinstance(features, list), "features must be an array")
    for index, feature in enumerate(features, start=1):
        require(isinstance(feature, dict), f"feature {index} must be an object")
        requirement = feature.get("id")
        require(
            isinstance(requirement, str) and requirement.strip(),
            f"feature {index} has invalid id",
        )
        group = feature.get("group")
        require(isinstance(group, str) and group.strip(), f"{requirement}: invalid group")
    expected = {f"AD-F-{index:03d}" for index in range(1, 210)}
    actual = [feature["id"] for feature in features]
    require(len(actual) == len(set(actual)) == 209, "requirement duplication or scope reduction")
    require(set(actual) == expected, "missing or invented source requirement")
    groups = {feature["group"] for feature in features}
    require(len(groups) == 57, "feature-group coverage changed")
    scope = ledger.get("scope")
    require(isinstance(scope, dict), "invalid ledger scope")
    for key, actual_count, label in (
        ("requirements", len(features), "requirement"),
        ("feature_groups", len(groups), "feature-group"),
        ("release_gates", ROADMAP_RELEASE_GATE_COUNT, "release-gate"),
    ):
        declared_count = scope.get(key)
        require(
            type(declared_count) is int and declared_count == actual_count,
            f"inconsistent declared {label} count",
        )
    rows = []
    for feature in features:
        row = feature.get("source_row")
        require(
            type(row) is int and row > 1 and feature.get("source_sheet") == "AD 功能清单",
            "invalid workbook source row or sheet",
        )
        rows.append(row)
    require(len(rows) == len(set(rows)), "duplicate workbook source row")
    issue_by_group = {}
    group_by_issue = {}
    for feature in features:
        group, issue = feature["group"], feature.get("issue")
        require(matches(ISSUE_URL, issue), f"{feature['id']}: invalid requirement issue link")
        require(
            issue_by_group.setdefault(group, issue) == issue,
            f"{group}: feature group maps to multiple issues",
        )
        require(
            group_by_issue.setdefault(issue, group) == group,
            f"{issue}: feature issue maps to multiple groups",
        )
    # A JSON object with record IDs as keys otherwise iterates, sorts and
    # hashes identically to the required array of IDs.
    for feature in features:
        for key in ("field_records", "ui_records"):
            records = feature.get(key)
            require(
                isinstance(records, list) and all(isinstance(record, str) for record in records),
                f"{feature['id']}: {key} must be an array of record IDs",
            )
    field_ids = [record for feature in features for record in feature["field_records"]]
    unique_fields = set(field_ids)
    require(len(field_ids) == len(unique_fields), "duplicate field record")
    require(unique_fields == {f"FLD-{index:04d}" for index in range(1, 3259)}, "field mapping reduced")
    # Sharing a control across features is valid; repeating one association is not.
    ui_ids = set()
    for feature in features:
        controls = feature["ui_records"]
        unique_controls = set(controls)
        require(
            len(controls) == len(unique_controls),
            f"{feature['id']}: duplicate UI control on feature",
        )
        ui_ids.update(unique_controls)
    require(ui_ids == {f"UI-{index:04d}" for index in range(1, 805)}, "UI mapping reduced")
    workbook = ledger.get("source_workbook")
    require(isinstance(workbook, dict), "invalid source workbook")
    workbook_sha = workbook.get("sha256")
    require(matches(re.compile(r"[a-f0-9]{64}"), workbook_sha), "invalid workbook SHA-256")
    require(
        frozen_mapping_sha256(workbook_sha, features) == FROZEN_MAPPING_SHA256,
        "frozen workbook mapping changed",
    )
    check_descriptors(workbook, features)
    allowed = {"not_started", "in_progress", "implemented_verified_slice", "accepted"}
    for feature in features:
        status = feature.get("status")
        require(
            isinstance(status, str) and status in allowed,
            f"{feature['id']}: invalid requirement status",
        )
        product_accepted = feature.get("product_accepted")
        require(
            type(product_accepted) is bool and product_accepted == (status == "accepted"),
            f"{feature['id']}: inconsistent acceptance status",
        )
        if status in {"implemented_verified_slice", "accepted"}:
            check_evidence(feature)
    accepted_count = scope.get("product_accepted")
    require(
        type(accepted_count) is int and accepted_count == sum(f["product_accepted"] for f in features),
        "inconsistent total product acceptance",
    )
    print("Requirements: 209 unique AD-F records, 57 groups, 3258 fields, 804 controls, source rows and evidence boundaries verified")


if __name__ == "__main__":
    main()
