import { useState } from "react";
import { Archive, Bookmark, ChevronDown, ChevronRight, Coins, Download, Layers, Monitor, Moon, Smartphone, Sun, Upload } from "lucide-react";
import { toast } from "sonner";
import { HomeScreenSettings, TabOrderSettings } from "@/components/shell/nav-settings";
import { CURRENCIES, currencyLabel, type Currency } from "@/lib/money";
import { tabLabel, withDockOrder, withHomeScreen, withTabVisibility } from "@/lib/navigation";
import type { AppSettings, DockTab, ThemeMode } from "@/types/wishlist";

export function CabinetScreen({
  theme,
  currency,
  settings,
  onTheme,
  onCurrency,
  onSettings,
  onExport,
  onImport,
  onInstall,
  onOpenArchive,
}: {
  theme: ThemeMode;
  currency: Currency;
  settings: AppSettings;
  onTheme: (mode: ThemeMode) => void;
  onCurrency: (currency: Currency) => void;
  onSettings: (patch: Partial<AppSettings>) => void;
  onExport: () => void;
  onImport: () => void;
  onInstall: () => void;
  onOpenArchive: () => void;
}) {
  const [panel, setPanel] = useState<"home" | "order" | null>(null);

  function chooseHome(home: DockTab) {
    const result = withHomeScreen(settings, home);
    onSettings({ homeScreen: result.settings.homeScreen, dockHidden: result.settings.dockHidden });
    if (result.revealed) toast(`«${tabLabel(home)}» снова в панели и откроется при запуске`);
  }

  function changeOrder(order: DockTab[]) {
    const next = withDockOrder(settings, order);
    onSettings({ dockOrder: next.dockOrder });
  }

  function changeVisibility(tab: DockTab, visible: boolean) {
    const result = withTabVisibility(settings, tab, visible);
    if (result.blocked === "home") {
      toast("Это главный экран. Сначала назначьте другой раздел");
      return;
    }
    if (result.blocked === "last") {
      toast("Нужна хотя бы одна вкладка в панели");
      return;
    }
    onSettings({ dockHidden: result.settings.dockHidden });
    if (!visible && tab === "cabinet") {
      toast("Кабинет скрыт. Удерживайте нижнюю панель, чтобы открыть настройки");
    }
  }

  if (panel === "home") {
    return <HomeScreenSettings settings={settings} onChange={chooseHome} onClose={() => setPanel(null)} />;
  }

  if (panel === "order") {
    return (
      <TabOrderSettings
        settings={settings}
        onOrder={changeOrder}
        onVisibility={changeVisibility}
        onClose={() => setPanel(null)}
      />
    );
  }

  return (
    <section className="cabinet">
      <div className="page-head mobile-only">
        <span className="icon-btn" aria-hidden="true" />
        <h1>Кабинет</h1>
        <span className="icon-btn" aria-hidden="true" />
      </div>
      <div className="desktop-toolbar">
        <h1>Кабинет</h1>
      </div>

      <div className="cabinet-settings">
        <button type="button" className="cabinet-row glass" onClick={onOpenArchive}>
          <span className="cabinet-ico" aria-hidden="true">
            <Archive className="size-5" />
          </span>
          <span className="grow">
            <strong>Архив</strong>
            <small>Исполненные и отложенные желания</small>
          </span>
          <ChevronRight className="cabinet-chev size-4" />
        </button>

        <section>
          <h2>Навигация</h2>
          <div className="cabinet-card glass">
            <button type="button" onClick={() => setPanel("home")}>
              <span className="cabinet-ico" aria-hidden="true">
                <Bookmark className="size-5" />
              </span>
              <span className="grow">
                <strong>Главный экран</strong>
                <small>Сейчас: {tabLabel(settings.homeScreen)}</small>
              </span>
              <ChevronRight className="cabinet-chev size-4" />
            </button>
            <button type="button" onClick={() => setPanel("order")}>
              <span className="cabinet-ico" aria-hidden="true">
                <Layers className="size-5" />
              </span>
              <span className="grow">
                <strong>Порядок вкладок</strong>
                <small>Состав и порядок нижней панели</small>
              </span>
              <ChevronRight className="cabinet-chev size-4" />
            </button>
          </div>
        </section>

        <section>
          <h2>Внешний вид</h2>
          <div className="cabinet-segment" role="group" aria-label="Тема">
            <button type="button" aria-pressed={theme === "light"} onClick={() => onTheme("light")}>
              <Sun className="size-4" /> Светлая
            </button>
            <button type="button" aria-pressed={theme === "dark"} onClick={() => onTheme("dark")}>
              <Moon className="size-4" /> Тёмная
            </button>
            <button type="button" aria-pressed={theme === "system"} onClick={() => onTheme("system")}>
              <Monitor className="size-4" /> Системная
            </button>
          </div>
        </section>

        <label className="cabinet-row glass">
          <span className="cabinet-ico" aria-hidden="true">
            <Coins className="size-5" />
          </span>
          <span className="grow">
            <strong>Валюта</strong>
            <small>По умолчанию для новых желаний</small>
          </span>
          <span className="cabinet-currency">
            <select aria-label="Валюта" value={currency} onChange={(event) => onCurrency(event.target.value as Currency)}>
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {currencyLabel(code)}
                </option>
              ))}
            </select>
            <ChevronDown className="size-4" aria-hidden="true" />
          </span>
        </label>

        <section>
          <h2>Данные</h2>
          <div className="cabinet-card glass">
            <button type="button" onClick={onExport}>
              <span className="cabinet-ico" aria-hidden="true">
                <Download className="size-5" />
              </span>
              <span className="grow">
                <strong>Скачать данные</strong>
                <small>Резервная копия на устройство</small>
              </span>
              <ChevronRight className="cabinet-chev size-4" />
            </button>
            <button type="button" onClick={onImport}>
              <span className="cabinet-ico" aria-hidden="true">
                <Upload className="size-5" />
              </span>
              <span className="grow">
                <strong>Загрузить данные</strong>
                <small>Восстановить из копии</small>
              </span>
              <ChevronRight className="cabinet-chev size-4" />
            </button>
          </div>
        </section>

        <button type="button" className="cabinet-row glass" onClick={onInstall}>
          <span className="cabinet-ico" aria-hidden="true">
            <Smartphone className="size-5" />
          </span>
          <span className="grow">
            <strong>Установи Wishlist как приложение</strong>
            <small>Работает офлайн, быстро и всегда под рукой.</small>
          </span>
          <ChevronRight className="cabinet-chev size-4" />
        </button>
      </div>
    </section>
  );
}
