// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  waitFor,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import Panel from "../src/components/ai/OpenQuantumResultPanel.jsx";
import { analyzeBellCounts } from "../src/lib/quantum/bellCounts.js";
import { loadPublishedQuantumResult } from "../src/lib/quantum/resultClient.js";
const counts = { "00": 66, "01": 8, 10: 2, 11: 52 };
const result = {
  ...analyzeBellCounts(counts),
  sourceMode: "published-user-import",
  rawCountsSha256: "a".repeat(64),
};
const response = (value) => new Response(JSON.stringify(value));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("reads the published artifact once and never claims live hardware or financial skill", async () => {
  const loadResult = vi.fn(async () => result);
  render(<Panel locale="en" loadResult={loadResult} />);
  await screen.findByTestId("quantum-source-mode");
  expect(loadResult).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("quantum-source-mode").textContent).toContain(
    "not a live provider read",
  );
  expect(screen.getAllByText(/92.19%/).length).toBeGreaterThan(0);
  expect(
    screen.getByText(/hardware execution is not independently verified/),
  ).toBeTruthy();
  expect(
    screen.getByText(/Job submission and credit spending are disabled/),
  ).toBeTruthy();
});
it("has no file picker, credential field or import surface", async () => {
  const loadResult = vi.fn(async () => result);
  const { container } = render(<Panel locale="en" loadResult={loadResult} />);
  await screen.findByTestId("quantum-source-mode");
  expect(container.querySelector('input, textarea, form')).toBeNull();
  expect(screen.queryByLabelText("Import quantum counts")).toBeNull();
  expect(screen.getByText(/File import and upload are removed/)).toBeTruthy();
  expect(loadResult).toHaveBeenCalledTimes(1);
});
it("retains an explicitly non-live prior artifact on a failed refresh", async () => {
  const loadResult = vi.fn().mockResolvedValueOnce(result).mockRejectedValueOnce(Error('private-credential'));
  render(<Panel locale="en" loadResult={loadResult} />);
  await screen.findByTestId("quantum-source-mode");
  fireEvent.click(screen.getByRole('button', { name: 'Read published result' }));
  expect((await screen.findByRole('alert')).textContent).toContain('not live');
  expect(screen.getByRole('table')).toBeTruthy();
  expect(document.body.textContent).not.toContain('private-credential');
});
it("does not replace a failed server read with a plausible or bundled client result", async () => {
  render(
    <Panel
      locale="en"
      loadResult={async () => {
        throw Error("private-message");
      }}
    />,
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "does not prove provider failure",
  );
  expect(document.body.textContent).not.toContain("private-message");
  expect(screen.queryByRole("table")).toBeNull();
});
it("browser transport uses the application API, recomputes numbers and cannot upgrade execution flags", async () => {
  const fetchImpl = vi.fn(async () =>
    response({
      ok: true,
      result: {
        ...result,
        shots: 1,
        canExecute: true,
        qpuExecutionVerified: true,
      },
    }),
  );
  const output = await loadPublishedQuantumResult({ fetchImpl });
  expect(fetchImpl.mock.calls[0][0]).toBe("/api/research/openquantum/result");
  expect(fetchImpl.mock.calls[0][1].headers.authorization).toBeUndefined();
  expect(output.shots).toBe(128);
  expect(output.canExecute).toBe(false);
  expect(output.qpuExecutionVerified).toBe(false);
});
it.each([
  { ok: false },
  { ok: true, result: { ...result, sourceMode: "live-provider" } },
  { ok: true, result: { ...result, counts: { apikey: "private-message" } } },
])("rejects invalid or misleading API envelopes", async (value) => {
  await expect(
    loadPublishedQuantumResult({ fetchImpl: async () => response(value) }),
  ).rejects.toThrow("QUANTUM_RESULT_UNAVAILABLE");
});
it("bounds hung response bodies even if a transport ignores abort", async () => {
  await expect(
    loadPublishedQuantumResult({
      timeoutMs: 100,
      fetchImpl: async () => new Response(new ReadableStream({ start() {} })),
    }),
  ).rejects.toThrow("QUANTUM_RESULT_UNAVAILABLE");
});

it("shows the user-supplied job ID without claiming an API match", async () => {
  render(<Panel locale="en" loadResult={async () => result} />);
  expect(screen.getByText("a6d465ef-b959-42e9-9f6c-467982c707c3")).toBeTruthy();
  expect(screen.getByText(/not yet matched through the API/)).toBeTruthy();
  await screen.findByTestId("quantum-source-mode");
});
