import { useState } from "react";
import { Field } from "@/shared/ui/Field";
import type { ClientWorkflow, WorkflowStage } from "./api";
import { dateLabel, rubles } from "./WorkflowFields";

type CreditInput = {
  kind: string;
  amount: string;
  credited_on: string;
  beneficiary: "agent" | "client";
};

export function WorkflowCredits({
  workflow,
  clientName,
  busy,
  onCredit,
}: {
  workflow: ClientWorkflow | null;
  clientName: string;
  busy: boolean;
  onCredit: (body: CreditInput) => void;
}) {
  const available = workflow?.stages.filter((stage) => stage.can_credit) ?? [];
  const [selected, setSelected] = useState(
    available.find((stage) => stage.key === "main")?.key ?? available[0]?.key ?? "",
  );
  const stage = available.find((item) => item.key === selected);
  const credits = workflow?.credits ?? [];
  const total = credits.reduce((sum, entry) => sum + Number(entry.amount), 0);
  return (
    <section className="card workflow-credits" aria-labelledby="workflow-credits-title">
      <div className="workflow-credits-heading">
        <h2 id="workflow-credits-title">Зачёт в оплату РЮ</h2>
        {credits.length > 0 && <strong>Всего зачтено: {rubles(String(total))}</strong>}
      </div>
      <p className="admin-form-help">
        Вознаграждение можно направить на оплату юридических услуг за агента или за этого клиента.
        Депозит учитывается отдельно.
      </p>
      {stage && workflow?.input.contract_date ? (
        <>
          <label className="workflow-credit-source">
            Из какой выплаты
            <select
              value={selected}
              disabled={busy}
              onChange={(event) => setSelected(event.target.value)}
            >
              {available.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label} · остаток {rubles(item.remaining_amount ?? item.amount)}
                </option>
              ))}
            </select>
          </label>
          <CreditForm
            key={stage.key}
            stage={stage}
            busy={busy}
            contractDate={workflow.input.contract_date}
            clientName={clientName}
            onCredit={onCredit}
          />
        </>
      ) : (
        <p className="workflow-credit-empty">
          {!workflow?.input.contract_date
            ? "Сначала укажите и сохраните дату договора и суммы вознаграждения в разделе «Договор и расчёт выплат»."
            : "Доступного остатка для зачёта нет. Выплаченные и ранее зачтённые суммы закрыты."}
        </p>
      )}
      {credits.length > 0 && (
        <div className="workflow-credit-history">
          <h3>История зачётов</h3>
          <ul className="settlement-credit-history">
            {credits.map((entry, index) => (
              <li key={index}>
                <strong>{rubles(entry.amount)}</strong> · {dateLabel(entry.date)}
                <p>
                  {entry.beneficiary === "agent" ? "За агента" : `За клиента: ${clientName}`} ·{" "}
                  {workflow?.stages.find((item) => item.key === entry.kind)?.label}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function CreditForm({
  stage,
  busy,
  contractDate,
  clientName,
  onCredit,
}: {
  stage: WorkflowStage;
  busy: boolean;
  contractDate: string;
  clientName: string;
  onCredit: (body: CreditInput) => void;
}) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const remaining = stage.remaining_amount ?? stage.amount;
  const [amount, setAmount] = useState(remaining);
  const [date, setDate] = useState(today);
  const [beneficiary, setBeneficiary] = useState<"agent" | "client">("agent");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (
          window.confirm(
            `Зачесть ${rubles(amount)} в оплату юридических услуг ${beneficiary === "agent" ? "за агента" : `за клиента: ${clientName}`}?`,
          )
        ) {
          onCredit({ kind: stage.key, amount, credited_on: date, beneficiary });
        }
      }}
    >
      <fieldset className="workflow-credit-fields" disabled={busy}>
        <label>
          За кого зачесть
          <select
            value={beneficiary}
            onChange={(event) => setBeneficiary(event.target.value as "agent" | "client")}
          >
            <option value="agent">За агента</option>
            <option value="client">За клиента: {clientName}</option>
          </select>
        </label>
        <Field
          label="Сумма зачёта, ₽"
          type="number"
          min="0.01"
          step="0.01"
          max={remaining}
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <Field
          label="Дата зачёта"
          type="date"
          min={contractDate}
          max={today}
          required
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        <div className="workflow-credit-actions">
          <button type="button" className="nav-link" onClick={() => setAmount(remaining)}>
            Весь остаток
          </button>
          <button type="submit" className="button">
            Сохранить зачёт
          </button>
        </div>
      </fieldset>
    </form>
  );
}
