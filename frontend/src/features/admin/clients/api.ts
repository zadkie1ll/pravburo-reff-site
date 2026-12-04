import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/shared/api/client";

export interface ExistingClient {
  id: number;
  agent_id: number;
  agent_name: string;
  agent_email: string | null;
  full_name: string;
  phone: string | null;
  bitrix_deal_id: string;
  bitrix_deal_url?: string;
  stage_label: string;
  current_amount: string | null;
  current_status: string | null;
  payout_due_date?: string | null;
  payout_due_date_label?: string | null;
  admin_note: string | null;
  created_at_label: string;
  workflow?: ClientWorkflow | null;
}

export interface ClientsList {
  rows: ExistingClient[];
  page: number;
  total_pages: number;
  total_count: number;
}

export interface ClientInput {
  workflow?: WorkflowInput;
  agent_id: number;
  deal_id: string;
  full_name: string;
  phone: string;
  admin_note: string;
  current_amount: string | null;
  payout_due_date?: string | null;
}

export interface DealSnapshot {
  deal_id: string;
  deal_url?: string;
  full_name: string;
  phone: string | null;
  stage_code: string;
  stage_label: string;
  category_id: number;
  first_payment: string | null;
  paid_in_full: boolean;
}

export interface BitrixCandidate {
  kind: "deal" | "lead";
  id: number;
  title: string;
  full_name: string;
  phone: string | null;
  category_id: number | null;
  category_label: string;
  stage_code: string;
  stage_label: string;
  url: string;
}

export interface BitrixSearchResults {
  rows: BitrixCandidate[];
  has_more: boolean;
  page: number;
}

/** Validate locally; the API verifies the portal host before reading a deal. */
export function parseDealReference(value: string): string | null {
  const reference = value.trim();
  if (/^[1-9]\d*$/.test(reference)) return reference;
  try {
    const url = new URL(reference);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return /^\/crm\/deal\/details\/([1-9]\d*)\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export interface ClientFilters {
  q: string;
  agentId: number | null;
  page: number;
}

export function positiveId(value: string | null): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function clientsSearch({ q, agentId, page }: ClientFilters): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (agentId !== null) params.set("agent_id", String(agentId));
  if (page > 1) params.set("page", String(page));
  return params.size ? `?${params}` : "";
}

const BASE = "/api/v1/site/admin/clients";
const KEY = ["admin", "clients"] as const;

export function useClients(filters: ClientFilters) {
  const search = clientsSearch(filters);
  return useQuery({
    queryKey: [...KEY, search],
    queryFn: ({ signal }) => apiGet<ClientsList>(`${BASE}${search}`, signal),
    placeholderData: keepPreviousData,
  });
}

export function useFindDeal() {
  return useMutation({
    mutationFn: (reference: string) => {
      const value = reference.trim();
      return apiGet<DealSnapshot>(
        /^[1-9]\d*$/.test(value)
          ? `${BASE}/deals/${encodeURIComponent(value)}`
          : `${BASE}/deals/preview?${new URLSearchParams({ deal: value })}`,
      );
    },
  });
}

export function useSearchBitrixClients() {
  return useMutation({
    mutationFn: ({ q, page }: { q: string; page: number }) =>
      apiGet<BitrixSearchResults>(
        `${BASE}/search?${new URLSearchParams({ q, page: String(page) })}`,
      ),
  });
}

export function useAddClient() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ClientInput) => apiPost<ExistingClient>(BASE, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: KEY });
      void client.invalidateQueries({ queryKey: ["admin", "partners"] });
    },
  });
}

export function useUpdateClientPayout(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { current_amount: string; payout_due_date: string }) =>
      apiPost<ExistingClient>(`${BASE}/${id}/payout`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useUpdateClient(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { full_name: string; phone: string; admin_note: string }) =>
      apiPost<ExistingClient>(`${BASE}/${id}`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export interface WorkflowInput {
  initial_credits?: { kind: string; amount: string; credited_on: string; beneficiary: string }[];
  version: number;
  contract_status?: "not_signed" | "date_unknown" | "signed";
  contract_date: string | null;
  first_payment: string;
  deposit_paid_on: string | null;
  paid_in_full: boolean;
  advance_amount: string;
  main_amount: string;
  curator_amount: string;
  advance_due_on: string | null;
  main_due_on: string | null;
  advance_paid_on: string | null;
  main_paid_on: string | null;
  curator_paid_on: string | null;
}
export interface WorkflowCredit {
  kind: string;
  amount: string;
  date: string;
  beneficiary: "agent" | "client";
}
export interface WorkflowStage {
  credited_amount?: string;
  remaining_amount?: string;
  can_credit?: boolean;
  key: string;
  label: string;
  amount: string;
  due_on: string | null;
  paid_on: string | null;
  status: string;
  reward_id: number | null;
  recipient: string | null;
  historical: boolean;
}
export interface ClientWorkflow {
  credits?: WorkflowCredit[];
  next_due_on?: string | null;
  curator_phone?: string | null;
  version: number;
  input: WorkflowInput;
  stages: WorkflowStage[];
  status_label: string;
  outstanding: string;
  curator_name: string | null;
  curator_id: number | null;
}
export interface WorkflowDefaults {
  advance_amount: string;
  main_amount: string;
  curator_amount: string;
  curator_id: number | null;
  curator_name: string | null;
  agent_phone: string | null;
  curator_phone: string | null;
  level: string;
}
const WORKFLOW = "/api/v1/site/admin/client-workflows";
export function useWorkflowDefaults(agentId: number | null, date: string) {
  return useQuery({
    queryKey: ["admin", "workflow-defaults", agentId, date],
    enabled: agentId !== null && /^\d{4}-\d{2}-\d{2}$/.test(date),
    queryFn: ({ signal }) =>
      apiGet<WorkflowDefaults>(
        `${WORKFLOW}/defaults?${new URLSearchParams({ agent_id: String(agentId), contract_date: date })}`,
        signal,
      ),
  });
}
export function useClientWorkflow(id: number) {
  return useQuery({
    queryKey: ["admin", "client-workflow", id],
    queryFn: ({ signal }) =>
      apiGet<{ id: number; agent_id: number; full_name: string; workflow: ClientWorkflow | null }>(
        `${WORKFLOW}/${id}`,
        signal,
      ),
  });
}
export function useSaveClientWorkflow(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: WorkflowInput) => apiPost<ClientWorkflow>(`${WORKFLOW}/${id}`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}
export function usePayWorkflow(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { kind: string; version: number; paid_on: string }) =>
      apiPost<ClientWorkflow>(`${WORKFLOW}/${id}/${body.kind}/pay`, {
        version: body.version,
        paid_on: body.paid_on,
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useCreditWorkflow(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      kind,
      ...body
    }: {
      kind: string;
      version: number;
      amount: string;
      credited_on: string;
      beneficiary: "agent" | "client";
    }) => apiPost<ClientWorkflow>(`${WORKFLOW}/${id}/${kind}/credit`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}
