import { afterEach, describe, expect, it, vi } from "vitest";
import {
  operationAccountAPI,
  type OperationReceipt,
} from "./operation-account-api";

const proof = { actorPassword: "", totpCode: "" };
const original = {
  accountId: "account-a",
  expectedRevision: "2",
  idempotencyKey: "fixture",
};
const cases = [
  {
    kind: "create",
    input: {
      domainId: "domain-a",
      expectedDomainRevision: "2",
      username: "",
      password: "",
      idempotencyKey: "fixture",
    },
    change: { domainId: "domain-b" },
    wrong: { domainId: "domain-b" },
  },
  {
    kind: "update",
    input: { ...original, label: "fixture" },
    change: { accountId: "account-b", expectedRevision: "3" },
    wrong: { accountId: "account-b", revision: "4", currentRevision: "4" },
  },
  {
    kind: "delete",
    input: { ...original, confirmAccountId: "account-a" },
    change: { accountId: "account-b", expectedRevision: "3" },
    wrong: { accountId: "account-b", revision: "4", currentRevision: "4" },
  },
] as const;

afterEach(() => vi.unstubAllGlobals());

describe.each(cases)("operation-account $kind receipt binding", (fixture) => {
  const start = (malformed: Record<string, unknown> = {}) => {
    const signal = new AbortController().signal;
    let respond!: (value: Response) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    function send<T extends object>(
      original: T,
      mutate: (
        input: T,
        proof: { actorPassword: string; totpCode: string },
        csrf: string,
        signal: AbortSignal,
      ) => Promise<OperationReceipt>,
    ) {
      const input = Object.assign({ ...original }, malformed);
      return { input, result: mutate(input, proof, "", signal) };
    }
    const pending =
      fixture.kind === "create"
        ? send(fixture.input, operationAccountAPI.create)
        : fixture.kind === "update"
          ? send(fixture.input, operationAccountAPI.update)
          : send(fixture.input, operationAccountAPI.delete);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      `/api/operation-accounts/${fixture.kind}`,
      expect.objectContaining({
        method: "POST",
        signal,
        body: JSON.stringify({ ...fixture.input, ...malformed, ...proof }),
      }),
    );
    return { ...pending, respond };
  };
  const receipt: OperationReceipt = {
    operation: fixture.kind,
    accountId: "account-a",
    domainId: "domain-a",
    result: "SUCCESS",
    revision: "3",
    credentialRevision: "1",
    replayed: false,
    verificationState: "unverified",
    deleted: fixture.kind === "delete",
    currentRevision: "3",
    currentCredentialRevision: "1",
  };

  it("confirms the exact sent intent after caller input changes", async () => {
    const { input, respond, result } = start();
    Object.assign(input, fixture.change);
    respond(Response.json(receipt));
    await expect(result).resolves.toEqual(receipt);
  });

  it("rejects a receipt that only matches the changed input", async () => {
    const { input, respond, result } = start();
    Object.assign(input, fixture.change);
    respond(Response.json({ ...receipt, ...fixture.wrong }));
    await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("checks the same sent intent if input changes during JSON parsing", async () => {
    const { input, respond, result } = start();
    const response = Response.json(receipt);
    const json = response.json.bind(response);
    response.json = () => {
      Object.assign(input, fixture.change);
      return json();
    };
    respond(response);
    await expect(result).resolves.toEqual(receipt);
  });

  const requiredPins =
    fixture.kind === "create" ? ["domainId"] : ["accountId", "expectedRevision"];
  for (const field of requiredPins) {
    it(`fails closed if the required ${field} is absent from the sent JSON`, async () => {
      const { respond, result } = start({ [field]: undefined });
      respond(Response.json(receipt));
      await expect(result).rejects.toMatchObject({ code: "invalid_response" });
    });
  }

  it("preserves a server refusal", async () => {
    const { input, respond, result } = start();
    Object.assign(input, fixture.change);
    respond(Response.json({ error: "forbidden" }, { status: 403 }));
    await expect(result).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
});
