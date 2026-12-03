import { PageBack } from "@/shared/ui/PageBack";
import { useState, type FormEvent } from "react";

import { homeHref } from "@/app/layout/navigation";
import { useSession } from "@/features/session/useSession";
import { errorMessage } from "@/shared/api/errors";
import { usePageTitle } from "@/shared/hooks/usePageTitle";
import { ExternalLink } from "@/shared/ui/ExternalLink";
import { Field } from "@/shared/ui/Field";
import { PageError, PageLoader } from "@/shared/ui/PageState";
import { ServerRedirect } from "@/shared/ui/ServerRedirect";

import { useChooseFormat, useOnboardingOptions } from "./api";
import type { EmploymentFormat } from "./types";

export function OnboardingPage() {
  usePageTitle("Данные для выплат");
  const { data: session } = useSession();
  const { data, isPending, isError } = useOnboardingOptions();
  const choose = useChooseFormat();
  const [selected, setSelected] = useState<EmploymentFormat | null>(null);
  const [phone, setPhone] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [payoutDetails, setPayoutDetails] = useState("");
  const [inn, setInn] = useState("");

  // Already chose a format (or an admin): nothing to do here.
  if (session && !session.onboarding_required) {
    return <ServerRedirect to={homeHref(session.role, session.authenticated)} />;
  }
  if (isPending) return <PageLoader />;
  if (isError) return <PageError />;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (selected) {
      choose.mutate({
        employment_format: selected,
        phone,
        display_name: displayName,
        payout_details: payoutDetails,
        inn,
      });
    }
  }

  return (
    <>
      <PageBack to="/">← На главную</PageBack>
      <section className="hero">
        <p className="eyebrow">Первый вход</p>
        <h1>Данные для выплат</h1>
        <p>Укажите данные и реквизиты для получения вознаграждения.</p>
      </section>

      <section className="card">
        {choose.isError && (
          <div className="alert" role="alert">
            {errorMessage(choose.error)}
          </div>
        )}
        <form onSubmit={submit}>
          <h2>Есть три варианта</h2>
          <Field
            label="ФИО"
            name="display_name"
            maxLength={200}
            required
            autoComplete="name"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
          <Field
            label="Телефон"
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            required
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Field
            label="Реквизиты для выплат"
            name="payout_details"
            maxLength={200}
            required
            placeholder="Номер карты или телефон и банк получателя"
            aria-describedby="payout-details-help"
            value={payoutDetails}
            onChange={(event) => setPayoutDetails(event.target.value)}
          />
          <p id="payout-details-help" className="hint">
            Укажите номер банковской карты или номер телефона для перевода через СБП. При переводе
            по номеру телефона укажите банк получателя.
          </p>
          <div className="option-list">
            {data.options.map((option) => (
              <label className="option-card" key={option.value}>
                <input
                  type="radio"
                  name="employment_format"
                  value={option.value}
                  required
                  checked={selected === option.value}
                  onChange={() => setSelected(option.value)}
                />
                <span className="option-body">
                  <strong>{option.title}</strong>
                  <span>{option.text}</span>
                </span>
              </label>
            ))}
          </div>
          <Field
            label="ИНН"
            name="inn"
            maxLength={12}
            required={selected !== "individual"}
            placeholder="10 или 12 цифр"
            value={inn}
            onChange={(event) => setInn(event.target.value)}
          />
          <button className="button" type="submit" disabled={!selected || choose.isPending}>
            Продолжить
          </button>
        </form>
      </section>

      <section className="card">
        <h2>Ни один вариант не подходит?</h2>
        <p>
          Если ни один из вариантов вам не подходит, нужна помощь в выборе или вы сейчас проходите
          процедуру банкротства — напишите менеджеру, разберём вашу ситуацию индивидуально.
        </p>
        <ExternalLink className="button secondary" href={data.telegram_manager_url}>
          Написать менеджеру
        </ExternalLink>
      </section>
    </>
  );
}
