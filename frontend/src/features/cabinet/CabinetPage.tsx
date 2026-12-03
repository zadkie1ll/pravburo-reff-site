import { LogoutButton } from "@/features/auth/LogoutButton";
import { PushSubscribeButton } from "@/features/push/PushSubscribeButton";
import { usePageTitle } from "@/shared/hooks/usePageTitle";
import { AppLink } from "@/shared/ui/AppLink";
import { PageError, PageLoader } from "@/shared/ui/PageState";

import { useCabinet } from "./api";
import { ClientsTable } from "./ClientsTable";
import { FinanceCard } from "./FinanceCard";
import { LevelCard } from "./LevelCard";
import { LinkStatsCard } from "./LinkStatsCard";
import { ReferralLinkCard } from "./ReferralLinkCard";

export function CabinetPage() {
  usePageTitle("Кабинет агента");
  const { data: cabinet, isPending, isError } = useCabinet();

  if (isPending) return <PageLoader />;
  if (isError) return <PageError />;

  return (
    <>
      <aside className="payout-details-reminder" aria-labelledby="payout-details-reminder-title">
        <div>
          <strong id="payout-details-reminder-title">Актуальность реквизитов для выплат</strong>
          <p>
            При изменении банковских реквизитов своевременно обновите их в профиле. Указанные данные
            используются для перечисления вашего вознаграждения.
          </p>
        </div>
        <AppLink className="nav-link" to="/profile">
          Обновить реквизиты
        </AppLink>
      </aside>
      <section className="hero hero-wide">
        <p className="eyebrow">Личный кабинет</p>
        <div className="hero-header-row">
          <h1>{cabinet.name}</h1>
          <PushSubscribeButton />
        </div>
        <p>Ваша реферальная ссылка, статус клиентов и информация о вознаграждениях — всё здесь.</p>
      </section>

      <div className="dashboard-grid">
        <FinanceCard finance={cabinet.finance} />
        <ReferralLinkCard url={cabinet.referral_url} />
        <LinkStatsCard stats={cabinet.link_stats} />
      </div>

      <LevelCard level={cabinet.level} />
      <ClientsTable clients={cabinet.clients} />

      <div className="footer-actions">
        <span className="navigation-links">
          <AppLink className="nav-link" to="/payouts">
            Подробнее о выплатах
          </AppLink>
          <AppLink className="nav-link" to="/profile">
            Профиль
          </AppLink>
          <AppLink className="nav-link" to="/faq">
            Как это работает / FAQ
          </AppLink>
        </span>
        <LogoutButton />
      </div>
    </>
  );
}
