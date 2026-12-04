import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usePageTitle } from "@/shared/hooks/usePageTitle";
import { PageBack } from "@/shared/ui/PageBack";
import { PageError, PageLoader } from "@/shared/ui/PageState";
import { Field } from "@/shared/ui/Field";
import {
  useClientWorkflow,
  useSaveClientWorkflow,
  usePayWorkflow,
  useCreditWorkflow,
  type WorkflowStage,
  type ClientWorkflow,
} from "./api";
import { DeleteRecordButton } from "../deletions/DeleteRecordButton";
import { WorkflowFields, readWorkflow, workflowError, rubles, dateLabel } from "./WorkflowFields";

const stageStatuses: Record<string, string> = {
  paid: "Выплачено",
  credited: "Зачтено в оплату РЮ",
  ready: "К выплате",
  waiting: "Ожидаем оплату клиента",
  none: "Не предусмотрено",
  rejected: "Отклонено",
};
export function ClientWorkflowPage() {
  usePageTitle("Договор и выплаты");
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const query = useClientWorkflow(id);
  const save = useSaveClientWorkflow(id);
  const pay = usePayWorkflow(id);
  const credit = useCreditWorkflow(id);
  const [notice, setNotice] = useState("");
  if (query.isPending) return <PageLoader />;
  if (query.isError) return <PageError />;
  const { workflow, full_name: name, agent_id: agentId } = query.data;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    save.mutate(readWorkflow(event.currentTarget, workflow?.version ?? 0), {
      onSuccess: () => setNotice("Договор и выплаты сохранены"),
    });
  }
  const busy = save.isPending || pay.isPending || credit.isPending;
  return (
    <>
      <PageBack to="/admin/clients">← Действующие клиенты</PageBack>
      <section className="card">
        <p className="eyebrow">Действующий клиент</p>
        <h1>{name}</h1>
        <p>Договор и выплаты</p>
        <DeleteRecordButton
          kind="clients"
          id={id}
          name={name}
          disabled={save.isPending || pay.isPending || credit.isPending}
          onDeleted={() => navigate("/admin/clients", { state: { info: "Клиент удалён" } })}
        />
        {workflow && (
          <div className="settlement-summary">
            <strong>{workflow.status_label}</strong>
            <span>Всего к выплате: {rubles(workflow.outstanding)}</span>
          </div>
        )}
      </section>
      {notice && (
        <p role="status" className="notice-success">
          {notice}
        </p>
      )}
      {(save.error || pay.error || credit.error) && (
        <p className="alert" role="alert">
          {workflowError(save.error || pay.error || credit.error)}
        </p>
      )}
      {workflow?.input.contract_date && (
        <section className="settlement-stage-grid" aria-label="Состояние выплат">
          {workflow.stages.map((stage) => (
            <article className="settlement-stage" key={stage.key}>
              <h2>{stage.label}</h2>
              <span className={`settlement-badge ${stage.status}`}>
                {stageStatuses[stage.status] ?? stage.status}
              </span>
              <p className="settlement-amount">{rubles(stage.amount)}</p>
              {Number(stage.credited_amount ?? 0) > 0 && (
                <p>
                  Зачтено в РЮ: {rubles(stage.credited_amount!)}
                  <br />
                  Остаток: {rubles(stage.remaining_amount ?? stage.amount)}
                </p>
              )}
              {stage.recipient && <p>Получатель: {stage.recipient}</p>}
              <dl>
                <dt>Срок выплаты</dt>
                <dd>{dateLabel(stage.due_on)}</dd>
                <dt>Выплачено</dt>
                <dd>
                  {stage.paid_on
                    ? dateLabel(stage.paid_on)
                    : stage.status === "none"
                      ? "Не требуется"
                      : "Ещё не выплачено"}
                </dd>
              </dl>
              {stage.can_credit && (
                <CreditForm
                  key={`${stage.key}-${workflow.version}`}
                  stage={stage}
                  busy={busy}
                  contractDate={workflow.input.contract_date!}
                  onCredit={(body) =>
                    credit.mutate(
                      { ...body, kind: stage.key, version: workflow.version },
                      { onSuccess: () => setNotice("Зачёт в оплату юридических услуг сохранён") },
                    )
                  }
                />
              )}
              {stage.historical && <p className="hint">Выплачено до переноса</p>}
              {stage.status === "ready" &&
                (stage.key !== "bonus" ||
                  workflow.stages.find((item) => item.key === "main")?.status !== "ready") && (
                  <PaymentButton
                    busy={busy}
                    kind={stage.key}
                    workflow={workflow}
                    onPay={(date) => {
                      if (
                        window.confirm(
                          "Отметить выплату произведённой? Партнёру уйдёт уведомление.",
                        )
                      )
                        pay.mutate(
                          { kind: stage.key, version: workflow.version, paid_on: date },
                          { onSuccess: () => setNotice("Выплата отмечена") },
                        );
                    }}
                  />
                )}
              {stage.key === "bonus" &&
                stage.status === "ready" &&
                workflow.stages.find((item) => item.key === "main")?.status === "ready" && (
                  <p className="hint">Отмечается вместе с основной выплатой</p>
                )}
            </article>
          ))}
        </section>
      )}
      {!!workflow?.credits?.length && (
        <section className="card mt-20">
          <h2>История зачётов в оплату РЮ</h2>
          <ul className="settlement-credit-history">
            {workflow.credits.map((entry, index) => (
              <li key={index}>
                <strong>{rubles(entry.amount)}</strong> · {dateLabel(entry.date)}
                <p>
                  {entry.beneficiary === "agent" ? "За агента" : `За клиента: ${name}`} ·{" "}
                  {workflow.stages.find((stage) => stage.key === entry.kind)?.label}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card mt-20">
        <details className="settlement-settings" open={workflow ? undefined : true}>
          <summary>Договор и расчёт выплат — изменить</summary>
          <form key={workflow?.version ?? "new"} onSubmit={submit} className="settlement-form">
            <fieldset disabled={busy} className="settlement-form-body">
              <WorkflowFields agentId={agentId} workflow={workflow} />
              <div className="footer-actions">
                <button type="submit" className="button">
                  {save.isPending ? "Сохраняем…" : "Сохранить договор и выплаты"}
                </button>
              </div>
            </fieldset>
          </form>
        </details>
      </section>
    </>
  );
}
function PaymentButton({
  busy,
  kind,
  workflow,
  onPay,
}: {
  busy: boolean;
  kind: string;
  workflow: ClientWorkflow;
  onPay: (date: string) => void;
}) {
  const [date, setDate] = useState(
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date()),
  );
  return (
    <form
      className="settlement-pay"
      onSubmit={(event) => {
        event.preventDefault();
        onPay(date);
      }}
    >
      <Field
        label="Фактическая дата выплаты"
        type="date"
        required
        min={workflow.input.contract_date ?? undefined}
        value={date}
        onChange={(event) => setDate(event.target.value)}
        disabled={busy}
      />
      <button className="button" type="submit" disabled={busy}>
        {kind === "main"
          ? workflow.stages.some((stage) => stage.key === "bonus" && stage.status === "ready")
            ? "Основная и бонус выплачены"
            : "Основная выплачена"
          : kind === "curator"
            ? "Куратор получил"
            : kind === "bonus"
              ? "Бонус выплачен"
              : "Аванс выплачен"}
      </button>
    </form>
  );
}

function CreditForm({
  stage,
  busy,
  contractDate,
  onCredit,
}: {
  stage: WorkflowStage;
  busy: boolean;
  contractDate: string;
  onCredit: (body: {
    amount: string;
    credited_on: string;
    beneficiary: "agent" | "client";
  }) => void;
}) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
  const remaining = stage.remaining_amount ?? stage.amount;
  const [amount, setAmount] = useState(remaining);
  const [date, setDate] = useState(today);
  const [beneficiary, setBeneficiary] = useState<"agent" | "client">("agent");
  return (
    <details className="settlement-credit">
      <summary>Зачесть в оплату РЮ</summary>
      <form
        className="settlement-pay"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            window.confirm(
              `Зачесть ${rubles(amount)} в оплату юридических услуг ${beneficiary === "agent" ? "за агента" : "за этого клиента"}?`,
            )
          ) {
            onCredit({ amount, credited_on: date, beneficiary });
          }
        }}
      >
        <fieldset disabled={busy}>
          <label>
            За кого зачесть
            <select
              value={beneficiary}
              onChange={(event) => setBeneficiary(event.target.value as "agent" | "client")}
            >
              <option value="agent">За агента</option>
              <option value="client">За этого клиента</option>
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
          <button type="button" className="nav-link" onClick={() => setAmount(remaining)}>
            Весь остаток
          </button>
          <Field
            label="Дата зачёта"
            type="date"
            min={contractDate}
            max={today}
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <p className="hint">
            Зачёт уменьшает остаток вознаграждения. Депозит учитывается отдельно.
          </p>
          <button type="submit" className="button">
            Сохранить зачёт
          </button>
        </fieldset>
      </form>
    </details>
  );
}
