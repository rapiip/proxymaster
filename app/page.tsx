"use client";
import dynamic from "next/dynamic";
import { translate, navigation, descriptionsID } from "../ui/locale";
import { useState, useEffect, useCallback, useRef, useContext } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import {
  LayoutDashboard,
  Server,
  FolderOpen,
  Import,
  FlaskConical,
  Globe,
  Activity,
  Shuffle,
  Download,
  History,
  Settings,
  Search,
  Bell,
  Sun,
  Moon,
  Menu,
  Eye,
  EyeOff,
  LogOut,
  ChevronDown,
  ShieldCheck,
  X,
  Network,
  KeyRound,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Info,
} from "lucide-react";
import {
  PageHeading,
  Context,
  api,
  watch,
  Brand,
  ErrorBox,
  Modal,
  ConfirmModal,
  Status,
  Skeleton,
  go,
  paths,
  labels,
  message,
  type System,
  type Item,
  type ToastTone,
  type ToastAction,
  type ConfirmOptions,
  type SettingsDraft,
} from "../ui/common";
import { RouteMap } from "../ui/route-map";
import { Overview } from "../ui/dashboard";
import { PasswordForm } from "../ui/password";
import { CheckRuns } from "../ui/check-runs";
import { IncidentInbox } from "../ui/incidents";
import { productName } from "../lib/brand";

function RouteLoading() {
  const context = useContext(Context);
  return (
    <section className="route-loading" role="status" aria-label={context?.t("Loading…") ?? "Loading…"}>
      <Skeleton rows={5} height={24} />
    </section>
  );
}
const loading = () => <RouteLoading />;
const emptySettingsDraft: SettingsDraft = { values: {}, key: "", clear: false };

const Inventory = dynamic(
  () => import("../ui/inventory").then((m) => m.Inventory),
  { loading },
);
const Editor = dynamic(() => import("../ui/inventory").then((m) => m.Editor), {
  loading,
});
const Detail = dynamic(() => import("../ui/inventory").then((m) => m.Detail), {
  loading,
});
const Groups = dynamic(() => import("../ui/inventory").then((m) => m.Groups), {
  loading,
});
const ImportView = dynamic(
  () => import("../ui/transfer").then((m) => m.ImportView),
  { loading },
);
const ExportView = dynamic(
  () => import("../ui/transfer").then((m) => m.ExportView),
  { loading },
);
const HistoryView = dynamic(
  () => import("../ui/operations").then((m) => m.HistoryView),
  { loading },
);
const Intelligence = dynamic(
  () => import("../ui/operations").then((m) => m.Intelligence),
  { loading },
);
const Logs = dynamic(() => import("../ui/operations").then((m) => m.Logs), {
  loading,
});
const Rotation = dynamic(
  () => import("../ui/settings").then((m) => m.Rotation),
  { loading },
);
const SettingsView = dynamic(
  () => import("../ui/settings").then((m) => m.SettingsView),
  { loading },
);

const icons = [
  LayoutDashboard,
  Server,
  FolderOpen,
  Import,
  FlaskConical,
  Globe,
  Activity,
  Shuffle,
  Download,
  History,
  Settings,
];

const descriptions = [
  "Health, performance and activity across your proxy fleet.",
  "Manage endpoints, credentials and monitoring.",
  "Organize endpoints and compare group health.",
  "Validate records before adding them to your inventory.",
  "Run HTTPS checks and compare connection timings.",
  "Inspect public addresses and track exit changes.",
  "Track availability, latency and background checks.",
  "Select eligible proxies without routing device traffic.",
  "Download or copy a filtered configuration.",
  "Review changes, checks and security events.",
  "Configure this installation and its monitoring worker.",
];

function Login({
  done,
  error,
  lang,
}: {
  done: () => void;
  error: string;
  lang: string;
}) {
  const t = (s: string) => translate(lang, s);
  const {
      register,
      handleSubmit,
      formState: { isSubmitting },
    } = useForm<{ name: string; password: string }>(),
    [err, set] = useState(""),
    [visible, reveal] = useState(false);

  return (
    <main className="login">
      <div className="loginbox">
        <div className="login-art">
          <Brand />
          <RouteMap />
          <small>
            <ShieldCheck size={17} aria-hidden="true" />{" "}
            {t("Self-hosted workspace")}
          </small>
        </div>
        <div className="login-form">
          <h1>{t("Sign in")}</h1>
          <p>{t("Access your private proxy workspace.")}</p>
          <form
            onSubmit={handleSubmit(async (v) => {
              set("");
              try {
                await api("login", v);
                done();
              } catch (e) {
                set(message(e));
              }
            })}
          >
            <label>
              {t("Username")}
              <input autoComplete="username" required {...register("name")} />
            </label>
            <label htmlFor="login-password">{t("Password")}</label>
            <span className="password-field">
              <input
                id="login-password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                required
                {...register("password")}
              />{" "}
              <button
                type="button"
                aria-label={t(visible ? "Hide password" : "Show password")}
                onClick={() => reveal(!visible)}
              >
                {visible ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </span>
            <ErrorBox error={err || error} />
            <button className="primary" disabled={isSubmitting}>
              {isSubmitting && (
                <Loader2 size={16} className="spin" aria-hidden="true" />
              )}
              {t(isSubmitting ? "Signing in…" : "Sign in")}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}

type ConfirmState = ConfirmOptions & { resolve: (ok: boolean) => void };

export default function Home() {
  const [sys, set] = useState<System | null>(),
    [err, fail] = useState(""),
    [version, bump] = useState(0),
    [screen, show] = useState(0),
    [mobile, drawer] = useState(false),
    [menu, popup] = useState(""),
    [theme, change] = useState(""),
    [cachedLang, setCachedLang] = useState("en"),
    [toast, setToast] = useState<{ text: string; tone: ToastTone; action?: ToastAction } | null>(
      null,
    ),
    [toastHosts, setToastHosts] = useState<HTMLDivElement[]>([]),
    [confirmState, setConfirmState] = useState<ConfirmState | null>(null),
    [selected, select] = useState<string[]>([]),
    [search, setSearch] = useState(""),
    [settingsDraft, setSettingsDraft] = useState(emptySettingsDraft),
    [checkRunId, setCheckRunId] = useState(""),
    [editor, editState] = useState<{ p?: Item; copy?: boolean }>(),
    [detail, view] = useState(""),
    menuButton = useRef<HTMLButtonElement>(null),
    sidebar = useRef<HTMLElement>(null),
    mainContent = useRef<HTMLElement>(null),
    input = useRef<HTMLInputElement>(null),
    navTriggeredClose = useRef(false),
    focusAfterNavigation = useRef(false),
    inventoryPresetRef = useRef<Record<string, string> | null>(null);

  const refresh = useCallback(() => bump((v) => v + 1), []);

  const notify = useCallback((text: string, tone: ToastTone = "info", action?: ToastAction) => {
    setToast(text ? { text, tone, action } : null);
  }, []);

  const registerToastHost = useCallback((host: HTMLDivElement) => {
    setToastHosts((current) => [...current, host]);
    return () => setToastHosts((current) => current.filter((item) => item !== host));
  }, []);

  const confirmAction = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setConfirmState({ ...opts, resolve });
      }),
    [],
  );

  const resolveConfirm = (ok: boolean) => {
    const current = confirmState;
    setConfirmState(null);
    current?.resolve(ok);
  };

  useEffect(() => {
    const nav = (event?: HashChangeEvent) => {
        const [path, query] = location.hash.slice(1).split("?");
        const next = paths.indexOf(path);
        if (event && next < 0 && location.hash) return;
        const run = new URLSearchParams(query).get("run") ?? "";
        setCheckRunId(next === 4 && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(run) ? run : "");
        focusAfterNavigation.current = !!event;
        show(Math.max(0, next));
        navTriggeredClose.current = true;
        drawer(false);
        popup("");
        view("");
        editState(undefined);
        window.scrollTo(0, 0);
      },
      keys = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          input.current?.focus();
        }
        if (e.key === "Escape") {
          navTriggeredClose.current = false;
          drawer(false);
          popup("");
        }
      },
      out = () => {
        set(null);
        fail("");
        setToast(null);
        setConfirmState(null);
        drawer(false);
        select([]);
        setSearch("");
        setSettingsDraft(emptySettingsDraft);
        editState(undefined);
        view("");
        popup("");
      };
    nav();
    change(localStorage.theme || "");
    if (localStorage.lang === "id" || localStorage.lang === "en") {
      setCachedLang(localStorage.lang);
    }
    window.addEventListener("hashchange", nav);
    window.addEventListener("keydown", keys);
    window.addEventListener("signedout", out);
    return () => {
      window.removeEventListener("hashchange", nav);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("signedout", out);
    };
  }, []);

  useEffect(() => {
    if (!Object.keys(settingsDraft.values).length && !settingsDraft.key && !settingsDraft.clear) return;
    const confirmLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [settingsDraft]);

  useEffect(() => {
    if (!mobile) return;
    navTriggeredClose.current = false;
    const button = menuButton.current;
    const desktop = matchMedia("(min-width: 981px)");
    const close = () => drawer(false);
    desktop.addEventListener("change", close);
    sidebar.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.focus();
    return () => {
      desktop.removeEventListener("change", close);
      if (!navTriggeredClose.current) {
        button?.focus({ preventScroll: true });
      }
    };
  }, [mobile]);

  useEffect(() => {
    if (mobile || !focusAfterNavigation.current) return;
    focusAfterNavigation.current = false;
    const main = mainContent.current;
    const target = main?.querySelector<HTMLElement>("h1") ?? main;
    target?.focus({ preventScroll: true });
  }, [screen, mobile, checkRunId]);

  const signedOut = sys === null;
  useEffect(() => {
    if (signedOut) return;
    let live = true;
    let lastFullRead = 0;
    const stop = watch(async (signal) => {
      try {
        const lightweight = Date.now() - lastFullRead < 60_000;
        const v = await api<System>("system", { lightweight }, false, signal);
        if (!lightweight) lastFullRead = Date.now();
        if (live) {
          set((current) => current === null ? null : { ...current, ...v });
          fail("");
        }
      } catch (e) {
        if (live) {
          fail(message(e) === "Sign in required" ? "" : message(e));
        }
      }
    }, 8000);
    return () => {
      live = false;
      stop();
    };
  }, [version, signedOut]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6500);
    return () => clearTimeout(timer);
  }, [toast]);

  const mode = theme || sys?.settings.theme || "dark";
  const activeLang = sys?.settings.language || cachedLang;

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.lang = activeLang;
    if (sys?.settings.language) {
      localStorage.lang = sys.settings.language;
      setCachedLang(sys.settings.language);
    }
    document.title = sys?.settings.app || productName;
  }, [mode, activeLang, sys]);

  const t = useCallback(
    (x: string, vars?: Record<string, string | number>) =>
      translate(activeLang, x, vars),
    [activeLang],
  );

  if (sys === undefined)
    return (
      <main className="login">
        <div className="boot-card">
          <Brand />
          {!err ? (
            <div className="boot-status" role="status">
              <Loader2 size={18} className="spin" aria-hidden="true" />
              <span>{t("Loading workspace…")}</span>
            </div>
          ) : (
            <>
              <ErrorBox error={err} />
              <button type="button" className="primary" onClick={refresh}>
                {t("Retry")}
              </button>
            </>
          )}
        </div>
      </main>
    );

  if (!sys)
    return (
      <Login done={() => set(undefined)} error={err} lang={activeLang} />
    );

  const lang = sys.settings.language,
    titles = lang === "id" ? navigation : labels;
  const heading = {
    title: titles[screen],
    description: (lang === "id" ? descriptionsID : descriptions)[screen],
  };

  const date = (v: unknown) =>
    v
      ? new Date(String(v)).toLocaleString(sys.settings.language, {
          timeZone: sys.settings.timezone,
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";

  const relativeDate = (v: unknown) => {
    if (!v) return "—";
    const d = new Date(String(v));
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (Number.isNaN(diffSec)) return "—";
    if (diffSec < 60 && diffSec >= -30) return t("Just now");
    const mins = Math.floor(diffSec / 60);
    if (mins >= 1 && mins < 60) return t("{n}m ago", { n: mins });
    const hours = Math.floor(mins / 60);
    if (hours >= 1 && hours < 24) return t("{n}h ago", { n: hours });
    const days = Math.floor(hours / 24);
    if (days >= 1 && days < 7) return t("{n}d ago", { n: days });
    return d.toLocaleDateString(sys.settings.language, {
      timeZone: sys.settings.timezone,
      month: "short",
      day: "numeric",
    });
  };

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      refresh();
      if (msg) notify(msg, "success");
      return true;
    } catch (e) {
      notify(t(message(e)), "error");
      return false;
    }
  };

  const copyText = async (text: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(label || t("Copied to clipboard"), "success");
    } catch {
      notify(t("Could not access clipboard"), "error");
    }
  };

  const openInventoryFilter = (preset: Record<string, string>) => {
    inventoryPresetRef.current = preset;
    setSearch("");
    go(1);
  };

  const consumeInventoryPreset = () => {
    const p = inventoryPresetRef.current;
    inventoryPresetRef.current = null;
    return p;
  };

  const edit = (p?: Item, copy = false) => {
    popup("");
    view("");
    editState({ p, copy });
  };

  const toggle = (v: string) => popup(menu === v ? "" : v);
  const toastHost = toastHosts.at(-1);
  const announcement = (
    <div className={toast ? "toast toast-" + toast.tone : "toast-empty"}>
      <div className="toast-message" role={toast?.tone === "error" ? "alert" : "status"}>
        {toast && (
          <>
            {toast.tone === "success" ? (
              <CheckCircle2 size={16} aria-hidden="true" />
            ) : toast.tone === "error" ? (
              <AlertCircle size={16} aria-hidden="true" />
            ) : (
              <Info size={16} aria-hidden="true" />
            )}
            <span>{toast.text}</span>
          </>
        )}
      </div>
      {toast?.action && <a href={toast.action.href} onClick={() => setToast(null)}>{toast.action.label}</a>}
      {toast && (
        <button
          type="button"
          className="icon-btn toast-dismiss"
          aria-label={t("Dismiss message")}
          onClick={() => setToast(null)}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  return (
    <Context.Provider
      value={{
        t,
        sys,
        version,
        refresh,
        notify,
        registerToastHost,
        confirmAction,
        run,
        copyText,
        openInventoryFilter,
        consumeInventoryPreset,
        selected,
        select,
        edit,
        view,
        search,
        setSearch,
        settingsDraft,
        setSettingsDraft,
        applySettings: (settings, keyed) => set((current) => current && { ...current, settings, keyed }),
        checkRunId,
        openCheckRun: (id) => { location.hash = `tester?run=${encodeURIComponent(id)}`; },
        date,
        relativeDate,
      }}
    >
      {!mobile && (
        <a
          className="skip-link"
          href="#main-content"
          onClick={(event) => {
            event.preventDefault();
            mainContent.current?.focus();
          }}
        >
          {t("Skip to main content")}
        </a>
      )}
      {mobile && (
        <button
          type="button"
          className="shade"
          aria-label={t("Close navigation")}
          tabIndex={-1}
          onClick={() => drawer(false)}
        />
      )}
      <aside id="sidebar" ref={sidebar} className={mobile ? "open" : ""}>
        <div className="side-brand">
          <Brand name={sys.settings.app} />
          <button
            type="button"
            className="close-nav"
            aria-label={t("Close navigation")}
            onClick={() => drawer(false)}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label={t("Workspace")}>
          {titles.map((label, i) => {
            const Icon = icons[i];
            return (
              <div key={paths[i]}>
                {[0, 4, 8].includes(i) && (
                  <small>
                    {t(
                      i === 0
                        ? "Workspace"
                        : i === 4
                          ? "Network"
                          : "Administration",
                    )}
                  </small>
                )}
                <a
                  href={"#" + paths[i]}
                  aria-current={screen === i ? "page" : undefined}
                  onClick={(event) => {
                    if (!mobile || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    if (screen === i && location.hash === event.currentTarget.hash) {
                      event.preventDefault();
                      navTriggeredClose.current = true;
                      focusAfterNavigation.current = true;
                      drawer(false);
                    }
                  }}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="sidefoot">
          <Network size={19} aria-hidden="true" />
          <div>
            <b>{t("Self-hosted")}</b>
            <small>{t(sys.online ? "Worker online" : "Worker offline")}</small>
            <small>{t("{n} active jobs", { n: sys.activeJobs })}</small>
          </div>
        </div>
      </aside>

      <div className="workspace" inert={mobile}>
        <div className="top">
          <button
            type="button"
            className="mobile"
            ref={menuButton}
            aria-expanded={mobile}
            aria-controls="sidebar"
            aria-label={t("Navigation")}
            onClick={() => drawer(true)}
          >
            <Menu size={19} aria-hidden="true" />
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              go(1);
            }}
          >
            <input
              ref={input}
              type="search"
              aria-label={t("Search proxies in inventory")}
              placeholder={t("Search proxies")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="search-submit" type="submit" aria-label={t("Open inventory search")}>
              <Search size={18} aria-hidden="true" />
            </button>
            <kbd>Ctrl K</kbd>
          </form>
          <button
            type="button"
            className="system"
            onClick={() => go(6)}
            title={
              sys.activeJobs > 0
                ? t("{n} active jobs", { n: sys.activeJobs })
                : undefined
            }
          >
            <Status v={sys.online ? "Worker online" : "Worker offline"} />
            {sys.activeJobs > 0 && (
              <span className="pill-live">{sys.activeJobs}</span>
            )}
          </button>
          <button
            type="button"
            title={t("Switch theme")}
            aria-label={t("Switch theme")}
            onClick={() => {
              const v = mode === "dark" ? "light" : "dark";
              localStorage.theme = v;
              change(v);
            }}
          >
            {mode === "dark" ? (
              <Sun aria-hidden="true" />
            ) : (
              <Moon aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label={t("Notifications")}
            aria-haspopup="dialog"
            aria-expanded={menu === "Notifications"}
            onClick={() => toggle("Notifications")}
          >
            <Bell aria-hidden="true" />
            {sys.unreadIncidents > 0 && <i className="dot" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="profile"
            aria-label={t("Account")}
            aria-haspopup="dialog"
            aria-expanded={menu === "Account"}
            onClick={() => toggle("Account")}
          >
            <span>{sys.user[0].toUpperCase()}</span>
            <b>{sys.user}</b>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </div>

        <main id="main-content" className="content" ref={mainContent} tabIndex={-1}>
          {err && (
            <ErrorBox
              error={
                t("Refresh failed. Displayed data may be outdated.") + " " + err
              }
            />
          )}
          {screen !== 0 && <PageHeading {...heading} add={screen === 1} />}
          {
            [
              <Overview key="o" {...heading} />,
              <Inventory key="i" />,
              <Groups key="g" />,
              <ImportView key="b" />,
              <div className="stack" key="t">
                {checkRunId && <CheckRuns />}
                <HistoryView />
                {!checkRunId && <CheckRuns />}
              </div>,
              <Intelligence key="ip" />,
              <div className="stack" key="m">
                <HistoryView monitoring />
                <CheckRuns />
              </div>,
              <Rotation key="r" />,
              <ExportView key="e" />,
              <Logs key="l" />,
              <SettingsView key="s" />,
            ][screen]
          }
        </main>
      </div>

      {menu && (
        <Modal title={menu} close={() => popup("")}>
          {menu === "Account" ? (
            <>
              <p>
                {sys.user} · {t("Administrator")}
              </p>
              <div className="account-actions">
                <button
                  type="button"
                  onClick={() => {
                    popup("");
                    go(10);
                  }}
                >
                  <Settings size={16} aria-hidden="true" />
                  {t("Settings")}
                </button>
                <button
                  type="button"
                  onClick={() => popup("Change password")}
                >
                  <KeyRound size={16} aria-hidden="true" />
                  {t("Change password")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      await api("logout");
                      window.dispatchEvent(new Event("signedout"));
                    })
                  }
                >
                  <LogOut size={16} aria-hidden="true" />
                  {t("Sign out")}
                </button>
              </div>
            </>
          ) : menu === "Change password" ? (
            <PasswordForm />
          ) : (
            <IncidentInbox close={() => popup("")} />
          )}
        </Modal>
      )}

      {editor && <Editor {...editor} close={() => editState(undefined)} />}
      {detail && <Detail id={detail} close={() => view("")} />}
      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          body={confirmState.body}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onConfirm={() => resolveConfirm(true)}
          onCancel={() => resolveConfirm(false)}
        />
      )}

      {toastHost ? createPortal(announcement, toastHost) : announcement}
    </Context.Provider>
  );
}
