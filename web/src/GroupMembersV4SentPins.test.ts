import { afterEach, expect, it, vi } from "vitest";
import type { Profile } from "./api";
import type { SourceChoice } from "./domain-selection-api";
import { groupMembersV4Read } from "./group-members-v4-read";

const profile = {
  ID: 1,
  username: "reader",
  role: "custom",
  priv: 0,
  csrfToken: "synthetic",
  needChangePwd: false,
  isExpired: false,
} as Profile;
const choice: SourceChoice = {
  domainId: "synthetic-domain",
  domain: "synthetic.invalid",
  revision: "9007199254740993",
  credentialRevision: "9007199254740995",
  dcHostName: "dc.synthetic.invalid",
  ldapAddr: "",
  port: "636",
  mode: "ldaps",
  credentialConfigured: true,
  connectionState: "unverified",
  source: "configured_connection",
  lastTest: null,
};
const first = "00000000-0000-0000-0000-000000000001";
const second = "00000000-0000-0000-0000-000000000002";
const detail = {
  domainId: choice.domainId,
  expectedRevision: choice.revision,
  expectedCredentialRevision: choice.credentialRevision,
  observationId: "obs-one",
  objectGUID: first,
};
const source = {
  server_name: "dc.synthetic.invalid",
  dc_host_name: "dc.synthetic.invalid",
  domain: "synthetic.invalid",
  naming_context: "DC=synthetic",
  started_at: "2026-10-10T00:00:00Z",
  completed_at: "2026-10-10T00:00:01Z",
  elapsed_milliseconds: 1000,
  pages: 1,
};
const row = {
  distinguishedName: "CN=Group,DC=synthetic",
  kind: "group",
  objectClass: ["group", "top"],
  samAccountName: null,
  userAccountControl: null,
  objectSid: null,
  mail: null,
  description: null,
  whenCreated: null,
  primaryGroupID: null,
  servicePrincipalName: null,
  rawMember: [],
  returnedMemberCount: 0,
  memberReadState: "returned",
};
const paths = {
  detail: "/api/group-assets/v4/members",
  page: "/api/directory/v4/observation",
  references: "/api/directory-assets/v4/raw-dn-references",
};
function body(op: keyof typeof paths, wrong = false) {
  const envelope = { dictionaryVersion: 4, observationId: detail.observationId, source };
  const page = { pageIdx: wrong ? 2 : 1, pageSize: 25, total: 0, totalPage: 0 };
  if (op === "page") return { ...envelope, available: true, list: [], page };
  const pinned = {
    ...envelope,
    selection: {
      domainId: choice.domainId,
      revision: choice.revision,
      credentialRevision: choice.credentialRevision,
    },
    object: { ...row, objectGUID: wrong && op === "detail" ? second : first },
  };
  if (op === "detail") return pinned;
  return {
    ...pinned,
    list: [],
    page,
    coverage: {
      groupCount: 1,
      memberReturnedGroupCount: 1,
      memberNotReturnedGroupCount: 0,
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

for (const op of ["detail", "page", "references"] as const) {
  for (const scenario of ["control", "before", "late-valid", "late-wrong", "source"]) {
    if (op === "detail" && scenario === "source") continue;
    it(`${op} binds sent query and source across ${scenario}`, async () => {
      const detailQuery = { ...detail };
      const listQuery = { domainId: detail.domainId, observationId: detail.observationId, pageIdx: 1, pageSize: 25 };
      const referenceQuery = { ...detail, pageIdx: 1, pageSize: 25 };
      const selected = { ...choice };
      const sent: URL[] = [];
      const sourcePins: (string | null)[] = [];
      const mutate = () => {
        detailQuery.objectGUID = second;
        listQuery.pageIdx = 2;
        referenceQuery.pageIdx = 2;
      };
      vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
        const url = new URL(input, "https://test.invalid");
        const ok = (value: unknown) => Response.json(value, { headers: { "X-ADTR-User-ID": "1" } });
        switch (url.pathname) {
          case "/api/auth/me":
            if (scenario === "before" && sent.length === 0) mutate();
            return ok(profile);
          case "/api/access/menu":
            return ok({ menu: ["domains", "directory_assets"].map((mark) => ({ mark, auth: { readable: true } })) });
          case "/api/access/check": {
            const request = JSON.parse(String(init?.body)) as { paths: string[] };
            return ok({ results: request.paths.map(() => true) });
          }
          case "/api/domain-selection/resolve": {
            const revision = url.searchParams.get("expectedRevision");
            sourcePins.push(revision);
            if (scenario === "source") selected.revision = "99";
            return ok({ selection: { ...choice, revision }, checkedAt: "2026-10-10T00:00:01Z" });
          }
          default:
            expect(url.pathname).toBe(paths[op]);
            sent.push(url);
            if (scenario.startsWith("late-")) mutate();
            return ok(body(op, scenario === "late-wrong"));
        }
      });
      const signal = new AbortController().signal;
      const result = op === "detail"
        ? groupMembersV4Read.detail(detailQuery, profile, signal)
        : op === "page"
          ? groupMembersV4Read.page(listQuery, selected, profile, signal)
          : groupMembersV4Read.references(referenceQuery, selected, profile, signal);
      if (scenario === "late-wrong")
        await expect(result).rejects.toMatchObject({ code: "invalid_response" });
      else expect(await result).toEqual(body(op));
      expect(sent).toHaveLength(1);
      expect(sent[0].searchParams.get(op === "detail" ? "objectGUID" : "pageIdx"))
        .toBe(op === "detail" ? first : "1");
      if (op !== "detail")
        expect(sourcePins).toEqual(
          scenario === "late-wrong" ? [choice.revision] : [choice.revision, choice.revision],
        );
    });
  }
}
