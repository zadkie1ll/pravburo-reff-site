import { usePageTitle } from "@/shared/hooks/usePageTitle";
import { PageBack } from "@/shared/ui/PageBack";
import { PageError, PageLoader } from "@/shared/ui/PageState";

import { useRates } from "./api";
import { RatesForm } from "./RatesForm";

export function AdminNetworkRatesPage() {
  usePageTitle("Суммы override по сети");
  const { data, isPending, isError } = useRates();

  if (isPending) return <PageLoader />;
  if (isError) return <PageError />;

  return (
    <>
      <PageBack to="/admin">← Админ-панель</PageBack>
      <section className="card">
        <p className="eyebrow">Администратор</p>
        <h1>Суммы override по сети</h1>
        <p>
          Прямой пригласивший получает один сетевой бонус при создании основной выплаты партнёру за
          привлечённого клиента. Используется ставка первого уровня. Например, Валера привёл Сашу —
          Валера получает свою основную выплату, а пригласившая Валеру Аня получает сетевой бонус.
          Второй и третий уровни в расчёте не используются.
        </p>
        <RatesForm rates={data.rates} />
      </section>
    </>
  );
}
